import * as XLSX from "xlsx";
import { db, ensureSchema } from "./db";
import type {
  DashboardData,
  DailyPoint,
  FunnelStats,
  GuideRow,
  InstructionSection,
  Kpis,
  MemberPerf,
  Quote,
  RefSite,
  SalesOrder,
  SourceStat,
} from "./types";
import { classifySite } from "./site-taxonomy";
import { filterRemovedRows } from "./cms-team";
import { loadMemberListEdits, type MemberListEdits } from "./member-list";
import { loadMemberTargets, type MemberTargetValue } from "./member-targets";
import { loadCmsTeam } from "./cms-team-store";
import { fetchQueryStats, type QuerySheetStats } from "./query-sheet";
import {
  emptySplit,
  monthKeyFromLabel,
  monthKeyOfDate,
  round1,
  splitOf,
} from "./service-split";

const SHEET_ID = "1g2J_pA9F2Tn9nSreafvia3cbRoDRONYJwFW_RruWRPo";
const GOOGLE_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx`;
const LOCAL_FALLBACK = "/home/z/my-project/upload/team_sheet.xlsx";

type Row = (string | number | Date | null)[];

/* ---------------- helpers ---------------- */

function str(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

function num(v: unknown): number {
  if (v === null || v === undefined || typeof v === "boolean") return 0;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

function toDateStr(v: unknown): string {
  if (v instanceof Date) {
    // Excel dates parsed by SheetJS come in local-ish UTC; keep the calendar day
    const y = v.getUTCFullYear();
    const m = String(v.getUTCMonth() + 1).padStart(2, "0");
    const d = String(v.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(EXCEL_EPOCH + v * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = str(v);
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 10);
}

const URL_RE = /https?:\/\/[^\s"'<>)]+/gi;

function firstUrl(s: string): string {
  const m = s.match(URL_RE);
  URL_RE.lastIndex = 0;
  return m ? m[0].replace(/[.,;]+$/, "") : "";
}

function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.\-,_'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fuzzyMatch(a: string, b: string): boolean {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.abs(x.length - y.length) > 4) return false;
  const threshold = Math.ceil(Math.min(x.length, y.length) / 8) + 1;
  if (x.length === y.length) {
    // same length: count position-wise substitutions (e.g. Rakibul/Rokibul)
    let diff = 0;
    for (let i = 0; i < x.length; i++) {
      if (x[i] !== y[i] && ++diff > threshold) return false;
    }
    return diff <= threshold;
  }
  // different lengths: shift-tolerant scan
  let diff = 0;
  const longer = x.length > y.length ? x : y;
  const shorter = x.length > y.length ? y : x;
  let j = 0;
  for (let i = 0; i < longer.length; i++) {
    if (longer[i] !== (shorter[j] ?? "\0")) diff++;
    else j++;
  }
  return diff + Math.max(0, shorter.length - j) <= threshold;
}

/** Convert a sheet to an array of rows, ALWAYS anchored at A1 so column indexes match the spreadsheet layout. */
function rowsOf(ws: XLSX.WorkSheet): Row[] {
  const ref = (ws["!ref"] as string) ?? "A1";
  const end = ref.includes(":") ? ref.split(":")[1] : ref;
  return XLSX.utils.sheet_to_json<Row>(ws, { header: 1, raw: true, defval: null, range: `A1:${end}` });
}

function findSheet(wb: XLSX.WorkBook, keywords: string[], exclude: string[] = []): XLSX.WorkSheet | null {
  const names = wb.SheetNames;
  for (const kw of keywords) {
    const hit = names.find(
      (n) =>
        n.toLowerCase().includes(kw.toLowerCase()) &&
        !exclude.some((e) => n.toLowerCase().includes(e.toLowerCase()))
    );
    if (hit) return wb.Sheets[hit];
  }
  return null;
}

/**
 * The sales tab. The sheet gets a fresh tab every month ("November 2026 Sales
 * Data", "December 2026 Sales Data", …) — always read the NEWEST one: that is
 * the month the dashboard should show, and finished months are already frozen
 * in the monthly-history snapshots. Falls back to the legacy single-tab search
 * (first "sales data" / "sales" match) when no month tab exists.
 */
function pickSalesSheet(wb: XLSX.WorkBook): { ws: XLSX.WorkSheet | null; tabName: string } {
  const candidates = wb.SheetNames.filter((n) => /sales\s*data/i.test(n));
  if (candidates.length) {
    let best = candidates[0];
    let bestKey = monthKeyFromLabel(best);
    for (const name of candidates.slice(1)) {
      const key = monthKeyFromLabel(name);
      if (key && (!bestKey || key > bestKey)) {
        best = name;
        bestKey = key;
      }
    }
    return { ws: wb.Sheets[best] ?? null, tabName: best };
  }
  // legacy layout: a single sales tab — same search order as before
  for (const kw of ["sales data", "sales"]) {
    const hit = wb.SheetNames.find((n) => n.toLowerCase().includes(kw.toLowerCase()));
    if (hit) return { ws: wb.Sheets[hit] ?? null, tabName: hit };
  }
  return { ws: null, tabName: "" };
}

/** "December 2026 Sales Data" → { key: "2026-12", label: "December 2026" }. */
function salesTabMonth(tabName: string): { key: string; label: string } {
  const key = monthKeyFromLabel(tabName);
  if (!key) return { key: "", label: "" };
  return { key, label: tabName.replace(/\s*sales\s*data\s*/i, "").replace(/\s+/g, " ").trim() };
}

function detectPlatform(s: string): string {
  const t = s.toLowerCase();
  if (t.includes("wix")) return "Wix";
  if (t.includes("shopify") || t.includes("shoify")) return "Shopify";
  if (t.includes("square")) return "Squarespace";
  if (t.includes("wordpress")) return "WordPress";
  if (t.includes("webflow")) return "Webflow";
  return s.replace(/website sample/gi, "").trim() || "Other";
}

/* ---------------- parsers ---------------- */

function parseOrders(rows: Row[]): SalesOrder[] {
  const out: SalesOrder[] = [];
  for (const row of rows) {
    const emp = str(row?.[1]);
    if (!emp) continue;
    const key = emp.toLowerCase();
    if (key.includes("employee") || /(^|\s)name(\s|$)/.test(key)) continue; // header rows
    if (key.startsWith("total")) continue;
    out.push({
      id: str(row?.[0]),
      employee: emp,
      department: str(row?.[2]),
      date: toDateStr(row?.[3]),
      source: str(row?.[4]),
      profile: str(row?.[5]),
      clientId: str(row?.[6]),
      orderNo: str(row?.[7]),
      service: str(row?.[8]) || "Other",
      status: str(row?.[9]) || "Unknown",
      amount: num(row?.[10]),
      fresh: str(row?.[11]),
    });
  }
  return out;
}

function parseDaily(rows: Row[]): DailyPoint[] {
  const map = new Map<string, DailyPoint>();
  for (const row of rows) {
    const d = toDateStr(row?.[13]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    // cms is recomputed from the real order rows in computeDashboard — the
    // sheet's daily block only supplies per-date sales/target aggregates
    map.set(d, { date: d, sales: num(row?.[14]), cms: 0, target: num(row?.[15]) });
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function parseDashboardExtras(rows: Row[]): {
  monthLabel: string;
  /** the sheet's top-block "MONTH TARGET" cell — a legacy all-lines figure
   *  that the manager no longer maintains; kept only as a fallback */
  monthTarget: number;
  /** the REAL month target: the CMS table's Total-row CMS Target — the sum
   *  of the team's per-member CMS targets ("monthly target = CMS target") */
  cmsMonthTarget: number;
  fixedDailyTarget: number;
  targets: Map<string, { target: number; queries: number; converted: number }>;
} {
  let monthLabel = "";
  let monthTarget = 0;
  let fixedDailyTarget = 0;
  const targets = new Map<string, { target: number; queries: number; converted: number }>();

  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      const s = str(row[c]).toUpperCase();
      if (s.includes("MONTH TARGET")) {
        for (let k = 1; k <= 6 && !monthTarget; k++) monthTarget = num(rows[r + k]?.[c]);
      }
      if (s.includes("FIXED AVERAGE DAILY TARGET")) {
        for (let k = 1; k <= 6 && !fixedDailyTarget; k++) fixedDailyTarget = num(rows[r + k]?.[c]);
      }
      if (/^(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\b/.test(s)) {
        monthLabel = monthLabel || str(row[c]);
      }
    }
  }

  // individual performance tables: the sheet's layout splits the old single
  // table in two — a CMS table (CMS Target / Achievement / Green / Yellow /
  // Gap / Total Queries / Total Converted / Conversion Ratio) and a Total
  // table (Total Target / Achievement / Green / Yellow). Locate both by their
  // header labels and merge: the CMS Target column wins (the member target is
  // a CMS target), the Total table fills members it alone knows, and
  // queries/converted come from whichever row carries them (the CMS table in
  // the new layout, the Total table in the old single-table layout).
  const totalTable = readMemberTable(rows, findMemberTable(rows, /total target/));
  const cmsTable = readMemberTable(rows, findMemberTable(rows, /cms target/));
  for (const [key, t] of totalTable.rows) {
    const cms = cmsTable.rows.get(key);
    targets.set(key, {
      target: cms?.target || t.target,
      queries: t.queries || cms?.queries || 0,
      converted: t.converted || cms?.converted || 0,
    });
  }
  // members only the CMS table knows (resilience: a sheet with just one table
  // still yields targets)
  for (const [key, t] of cmsTable.rows) {
    if (!targets.has(key)) targets.set(key, t);
  }

  // the month target = the CMS target: prefer the CMS table's own "Total"
  // row (the sheet's authoritative sum), fall back to summing the per-member
  // CMS targets, and only then to the legacy top-block MONTH TARGET cell.
  const cmsSum = [...cmsTable.rows.values()].reduce((s, t) => s + t.target, 0);
  const cmsMonthTarget = cmsTable.total?.target || cmsSum;

  return { monthLabel, monthTarget, cmsMonthTarget, fixedDailyTarget, targets };
}

/** Column positions of one member-performance table, found by header labels. */
interface MemberTableCols {
  headerR: number;
  nameC: number;
  targetC: number;
  queryC: number;
  convC: number;
}

/** Locate a member table: a "Name" cell whose row also holds the wanted target label. */
function findMemberTable(rows: Row[], targetLabel: RegExp): MemberTableCols | null {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      if (str(row[c]).toLowerCase() !== "name") continue;
      let targetC = -1;
      let queryC = -1;
      let convC = -1;
      for (let c2 = c + 1; c2 < row.length; c2++) {
        const t = str(row[c2]).toLowerCase();
        if (targetC < 0 && targetLabel.test(t)) targetC = c2;
        if (t.includes("total queries")) queryC = c2;
        if (t.includes("total converted")) convC = c2;
      }
      if (targetC >= 0) return { headerR: r, nameC: c, targetC, queryC, convC };
      break; // this row's "Name" header lacks the target column — keep scanning
    }
  }
  return null;
}

/**
 * Read one member table's rows into a nameKey → numbers map, plus its
 * "Total" row (the sheet's own column sums — the CMS table's Total-row
 * CMS Target is the team's real month target). Stops at "Total".
 */
function readMemberTable(
  rows: Row[],
  table: MemberTableCols | null
): {
  rows: Map<string, { target: number; queries: number; converted: number }>;
  total: { target: number; queries: number; converted: number } | null;
} {
  const out = new Map<string, { target: number; queries: number; converted: number }>();
  if (!table) return { rows: out, total: null };
  let total: { target: number; queries: number; converted: number } | null = null;
  for (let r = table.headerR + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const name = str(row[table.nameC]);
    if (!name) continue;
    if (name.toLowerCase().startsWith("total")) {
      total = {
        target: num(row[table.targetC]),
        queries: table.queryC >= 0 ? num(row[table.queryC]) : 0,
        converted: table.convC >= 0 ? num(row[table.convC]) : 0,
      };
      break;
    }
    out.set(normName(name), {
      target: num(row[table.targetC]),
      queries: table.queryC >= 0 ? num(row[table.queryC]) : 0,
      converted: table.convC >= 0 ? num(row[table.convC]) : 0,
    });
  }
  return { rows: out, total };
}

function parseQuotes(ws: XLSX.WorkSheet | null): Quote[] {
  if (!ws) return [];
  const rows = rowsOf(ws);
  const quotes: Quote[] = [];
  const width = Math.max(...rows.slice(0, 10).map((r) => r?.length ?? 0), 0);
  for (let c = 1; c < width; c += 5) {
    let title = "";
    let body = "";
    let titleRow = -1;
    for (let r = 0; r < Math.min(rows.length, 8); r++) {
      const v = str(rows[r]?.[c]);
      if (v) {
        title = v;
        titleRow = r;
        break;
      }
    }
    if (!title) continue;
    for (let r = titleRow + 1; r < Math.min(rows.length, titleRow + 40); r++) {
      const v = rows[r]?.[c];
      if (v === null || v === undefined) continue;
      body += (body ? "\n\n" : "") + str(v);
      if (body.length > 80) break;
    }
    if (body) {
      quotes.push({
        id: `quote-${c}`,
        title,
        body,
      });
    }
  }
  return quotes;
}

function cleanCategory(s: string): string {
  const firstLine =
    s
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)[0] ?? "";
  const cleaned = firstLine.replace(/^[-\d.\s•]+/, "").trim();
  if (/^top\s*(five|5)/i.test(cleaned)) return "Top Picks";
  return cleaned || "General";
}

function parseReferences(wb: XLSX.WorkBook): RefSite[] {
  const out: RefSite[] = [];
  const seen = new Set<string>();

  const add = (platform: string, category: string, rawUrl: string) => {
    const u = rawUrl.trim().replace(/[.,;]+$/, "");
    if (!/^https?:\/\//i.test(u)) return;
    const key = u.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const cls = classifySite(platform, category || "General", u);
    out.push({
      platform,
      websiteCategory: cls.websiteCategory,
      businessCategory: cls.businessCategory,
      category: category || "General",
      url: u,
    });
  };

  // Big reference sheet (Shopify / WordPress / Wix / Squarespace sample sections)
  const big = findSheet(wb, ["reference"], ["wix"]);
  if (big) {
    const rows = rowsOf(big);
    let platform = "Other";
    // carry-forward: URL column index -> last category seen for that column
    const carry = new Map<number, string>();
    for (const row of rows) {
      if (!row) continue;
      // a new platform banner starts a new section: reset stale categories
      let nextPlatform = platform;
      for (const cell of row) {
        const s = str(cell);
        if (/website sample/i.test(s)) nextPlatform = detectPlatform(s);
      }
      if (nextPlatform !== platform) {
        platform = nextPlatform;
        carry.clear();
      }
      for (let c = 0; c < row.length; c++) {
        const s = str(row[c]);
        if (!s) continue;
        if (/^https?:\/\//i.test(s)) {
          add(platform, carry.get(c) ?? "General", s);
          continue;
        }
        const low = s.toLowerCase();
        if (low === "categories" || low === "website url" || /^categro?y$/.test(low)) {
          carry.clear(); // column headers restart the section layout
          continue;
        }
        if (/website sample/i.test(s)) continue;
        const urls = s.match(URL_RE) ?? [];
        if (urls.length) {
          // list of URLs inside a text cell (e.g. "Top 5" blocks)
          const cat = /top\s*(five|5)/i.test(s) ? "Top Picks" : cleanCategory(s);
          for (const u of urls) add(platform, cat, u);
          continue;
        }
        const cat = cleanCategory(s);
        carry.set(c, cat);
        for (let k = c + 1; k <= c + 6; k++) carry.set(k, cat);
      }
    }
  }

  // Dedicated Wix reference tab (Category | URL)
  const wix = findSheet(wb, ["wix"]);
  if (wix) {
    const rows = rowsOf(wix);
    let cat = "";
    for (const row of rows) {
      if (!row) continue;
      for (let c = 0; c < Math.min(row.length, 4); c++) {
        const s = str(row[c]);
        if (!s) continue;
        if (/^https?:\/\//i.test(s)) {
          add("Wix", cat, s);
        } else {
          const low = s.toLowerCase();
          if (low === "categories" || low === "website url" || /^categro?y$/.test(low) || low === "url") continue;
          cat = cleanCategory(s);
        }
      }
    }
  }

  return out;
}

function parseGuide(ws: XLSX.WorkSheet | null): GuideRow[] {
  if (!ws) return [];
  const rows = rowsOf(ws);
  const out: GuideRow[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const platform = str(row[0]);
    if (!platform || platform.toLowerCase() === "platform") continue;
    out.push({
      platform,
      definition: str(row[1]),
      access: str(row[2]),
      benefits: str(row[3]),
      limitations: str(row[4]),
      salesTip: str(row[5]),
    });
  }
  return out;
}

function parseInstructions(ws: XLSX.WorkSheet | null): InstructionSection[] {
  if (!ws) return [];
  const rows = rowsOf(ws);
  const sections: InstructionSection[] = [];
  let cur: InstructionSection | null = null;
  for (const row of rows) {
    if (!row) continue;
    const a = str(row[0]);
    const b = str(row[1]);
    const f = str(row[5]);
    const k = str(row[10]);
    if (b && !a && !f && !/^https?:/i.test(b)) {
      cur = { section: b, items: [] };
      sections.push(cur);
      continue;
    }
    if (a && /^https?:/i.test(f)) {
      if (!cur) {
        cur = { section: "General", items: [] };
        sections.push(cur);
      }
      // stable id used by the admin tombstone layer ("sheet:<section>::<link>")
      cur.items.push({ id: `sheet:${cur.section}::${f}`, title: a, link: f, note: k || undefined });
    }
  }
  return sections.filter((s) => s.items.length > 0);
}

/* ---------------- main builder ---------------- */

async function readWorkbook(): Promise<{ wb: XLSX.WorkBook; source: string }> {
  try {
    // Hard 25s cap: a slow/hung sheet download must not eat the caller's
    // whole function window (insights gives its AI chain what's left).
    const res = await fetch(GOOGLE_URL, {
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 1000) throw new Error("Suspiciously small response");
    return { wb: XLSX.read(buf, { type: "buffer", cellDates: true }), source: "Google Sheets (live)" };
  } catch (e) {
    // Offline fallback — only usable where the snapshot file exists (sandbox /
    // self-hosted). On Vercel the local file is not deployed, so we surface a
    // clear "sheet not reachable" error instead of an ENOENT crash.
    const candidates = [
      LOCAL_FALLBACK,
      `${process.cwd()}/upload/team_sheet.xlsx`,
      `${process.cwd()}/../upload/team_sheet.xlsx`,
    ];
    for (const path of candidates) {
      try {
        const fs = await import("fs/promises");
        const buf = await fs.readFile(path);
        console.warn("Live sheet fetch failed, using local fallback:", (e as Error).message);
        return { wb: XLSX.read(buf, { type: "buffer", cellDates: true }), source: "Local snapshot (offline fallback)" };
      } catch {
        /* try next candidate */
      }
    }
    throw new Error(
      `Google Sheet fetch failed (${(e as Error).message}) and no local snapshot is available. Make sure the sheet is shared as "Anyone with the link can view".`
    );
  }
}

/** Everything parsed from the workbook that is NOT derived from the orders list. */
export interface ParsedWorkbook {
  source: string;
  sheetTitle: string;
  monthLabel: string;
  monthTarget: number;
  fixedDailyTarget: number;
  memberTargets: Map<string, { target: number; queries: number; converted: number }>;
  /** the month target = the CMS table's Total-row CMS Target (0 when the
   *  sheet has no CMS table — the legacy MONTH TARGET cell is the fallback) */
  cmsMonthTarget: number;
  /** per-date target lifted from the sales sheet's daily aggregate block */
  dailyTargets: Map<string, number>;
  quotes: Quote[];
  references: RefSite[];
  guide: GuideRow[];
  instructions: InstructionSection[];
  sheetOrders: SalesOrder[];
  /** live CMS queries/converted from the team's SAA query sheet (the sales
   *  workbook's own counts are cumulative and never reset monthly) */
  queryStats: QuerySheetStats;
}

async function fetchAndParse(): Promise<ParsedWorkbook> {
  const { wb, source } = await readWorkbook();
  const { ws: salesWs, tabName: salesTab } = pickSalesSheet(wb);
  const salesMonth = salesTabMonth(salesTab);
  const dashWs = findSheet(wb, ["dashboard"]);
  const quoteWs = findSheet(wb, ["qout", "quot"]);
  const guideWs = findSheet(wb, ["comparison"]);
  const instrWs = findSheet(wb, ["instruction"]);

  // the month key is known from the sales tab name — start the query-sheet
  // fetch now so it runs while the heavy workbook parse proceeds
  const queryStatsPromise = salesMonth.key
    ? fetchQueryStats(salesMonth.key)
    : Promise.resolve(emptyQueryStatsFallback());

  const salesRows = salesWs ? rowsOf(salesWs) : [];
  const sheetOrders = parseOrders(salesRows);
  const extras = dashWs
    ? parseDashboardExtras(rowsOf(dashWs))
    : { monthLabel: "", monthTarget: 0, cmsMonthTarget: 0, fixedDailyTarget: 0, targets: new Map<string, { target: number; queries: number; converted: number }>() };
  const dailyPoints = parseDaily(salesRows);
  // the sheet's daily-target block belongs to the month its tab represents.
  // When the block still carries an older month's dates (a copied-over block
  // the manager hasn't reset yet), those rows would graft stale targets onto
  // dead dates and blank the real month — keep only the tab's own month.
  const dailyTargets = new Map(
    dailyPoints
      .filter((d) => !salesMonth.key || monthKeyOfDate(d.date) === salesMonth.key)
      .map((d) => [d.date, d.target])
  );

  return {
    source,
    sheetTitle: wb.SheetNames[0] ?? "Sales Dashboard",
    monthLabel:
      extras.monthLabel ||
      salesMonth.label ||
      wb.SheetNames[0]?.replace(/\s*(Sales Dashboard|Dashboard)\s*/i, "").trim() ||
      "This Month",
    monthTarget: extras.monthTarget,
    cmsMonthTarget: extras.cmsMonthTarget,
    fixedDailyTarget: extras.fixedDailyTarget || (dailyPoints.length ? dailyPoints[dailyPoints.length - 1].target : 0),
    memberTargets: extras.targets,
    dailyTargets,
    quotes: parseQuotes(quoteWs),
    references: parseReferences(wb),
    guide: parseGuide(guideWs),
    instructions: parseInstructions(instrWs),
    sheetOrders,
    queryStats: await queryStatsPromise,
  };
}

/** a blank stats object for the rare legacy layout without a month-keyed tab */
function emptyQueryStatsFallback(): QuerySheetStats {
  return { tabName: "", members: new Map(), teamQueries: 0, teamConverted: 0, byDate: new Map() };
}

const isQuerySrc = (s: string) => /query/i.test(s);
const isBriefSrc = (s: string) => /brief|invitation/i.test(s);

/**
 * Build the dashboard payload from a parsed workbook and an orders list.
 * Used both with the sheet's own orders and with database-backed orders, so
 * every KPI/member/funnel number always reflects the active order list.
 *
 * manualTargets — admin-set targets from the dashboard (MemberTarget table);
 *   they override the sheet's CMS-table targets. With any override present,
 *   the month target is the sum of the effective per-member targets.
 * cmsTeam — the admin-managed CMS Sales Team roster (CmsTeamMember table);
 *   carried to the client so the team filter and placeholder chips follow
 *   the manager's live roster, not a hardcoded array.
 */
export function computeDashboard(
  p: ParsedWorkbook,
  orders: SalesOrder[],
  edits: MemberListEdits,
  manualTargets: Map<string, MemberTargetValue> = new Map(),
  cmsTeam: string[] = []
): DashboardData {
  // Admin-managed member list (Individual Performance): removed members never
  // reach any KPI, member row or order list, and hand-added members are always
  // listed. This filter covers both the sheet view and the DB view, and
  // because the returned payload carries the filtered list, "Sync from Sheet"
  // imports the sheet WITHOUT removed members' rows too.
  const activeOrders = filterRemovedRows(orders, edits.removedKeys);
  const byService: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  let green = 0;
  let yellow = 0;
  // service-line split across the whole team. The month target is a CMS
  // target ("monthly target = CMS target"), so "achievement" everywhere means
  // CMS sales; everything sold beyond the CMS platforms is still tracked, as
  // totalSales/others.
  let allLines = 0;
  let cmsTotal = 0;
  let otherTotal = 0;
  let crossTotal = 0;
  // CMS-only slices for the Overview — the Overview is a CMS dashboard, so
  // its order/green/yellow/funnel cards count CMS orders only.
  let cmsOrders = 0;
  let cmsDelivered = 0;
  let cmsWip = 0;
  let cmsGreen = 0;
  let cmsYellow = 0;
  let cmsQueryOrders = 0;
  let cmsQueryRevenue = 0;
  let cmsBriefOrders = 0;
  let cmsBriefRevenue = 0;
  for (const o of activeOrders) {
    allLines += o.amount;
    const sp = splitOf(o);
    cmsTotal += sp.cms;
    otherTotal += sp.other;
    crossTotal += sp.cross;
    const f = o.fresh.toLowerCase();
    if (f === "green") green += o.amount;
    else if (f === "yellow") yellow += o.amount;
    if (sp.cms > 0) {
      cmsOrders += 1;
      const st = o.status.toLowerCase();
      if (st === "delivered") cmsDelivered += 1;
      else if (st === "wip") cmsWip += 1;
      if (f === "green") cmsGreen += o.amount;
      else if (f === "yellow") cmsYellow += o.amount;
      if (isQuerySrc(o.source)) {
        cmsQueryOrders += 1;
        cmsQueryRevenue += o.amount;
      } else if (isBriefSrc(o.source)) {
        cmsBriefOrders += 1;
        cmsBriefRevenue += o.amount;
      }
      const svc = o.service.toLowerCase().startsWith("word") ? "WordPress" : o.service;
      byService[svc] = (byService[svc] ?? 0) + o.amount;
      bySource[o.source] = (bySource[o.source] ?? 0) + o.amount;
    }
    byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
  }

  // daily series: sales recomputed from the active orders (all lines + the
  // CMS-only line — the daily target is a CMS target), targets from the sheet.
  // sheet-only dates (zero-sale days) are kept so the chart shape is preserved.
  const salesByDate = new Map<string, number>();
  const cmsByDate = new Map<string, number>();
  for (const o of activeOrders) {
    if (!o.date) continue;
    salesByDate.set(o.date, (salesByDate.get(o.date) ?? 0) + o.amount);
    if (splitOf(o).cms > 0) cmsByDate.set(o.date, (cmsByDate.get(o.date) ?? 0) + o.amount);
  }
  const dateSet = new Set<string>([...p.dailyTargets.keys(), ...salesByDate.keys()]);
  const daily: DailyPoint[] = [...dateSet]
    .sort()
    .map((d) => ({
      date: d,
      sales: Math.round((salesByDate.get(d) ?? 0) * 10) / 10,
      cms: Math.round((cmsByDate.get(d) ?? 0) * 10) / 10,
      target: p.dailyTargets.get(d) ?? 0,
    }));

  const dailyAvg = daily.length ? daily.reduce((s, x) => s + x.sales, 0) / daily.length : 0;
  const dailyAvgCms = daily.length ? daily.reduce((s, x) => s + x.cms, 0) / daily.length : 0;
  // ── effective per-member targets ──
  // The sheet's CMS-table targets are the base; the admin's dashboard-set
  // targets (MemberTarget) override them per member. Resolution is exact key
  // first, then a tolerant contains-match so a spelling drift ("Md." dropped,
  // sheet spelling vs manager spelling) never splits a member in two rows.
  const effectiveTargets = new Map<string, { name: string; target: number }>();
  for (const [key, t] of p.memberTargets) {
    if (edits.removedKeys.has(key)) continue; // removed member — no target row either
    effectiveTargets.set(key, { name: key.replace(/\b\w/g, (ch) => ch.toUpperCase()), target: t.target });
  }
  for (const [mk, t] of manualTargets) {
    if (edits.removedKeys.has(mk)) continue;
    let hit = effectiveTargets.has(mk) ? mk : "";
    if (!hit) {
      hit =
        [...effectiveTargets.keys()].find(
          (k) => mk.length >= 6 && k.length >= 6 && (k.includes(mk) || mk.includes(k))
        ) || "";
    }
    effectiveTargets.set(hit || mk, { name: t.name, target: t.target });
  }

  // the month target is the CMS target — the CMS table's Total-row CMS Target
  // (the sum of the team's per-member CMS targets); the sheet's legacy
  // top-block MONTH TARGET cell is only a fallback for sheets without a CMS
  // table. When the manager has set dashboard targets, the sum of the
  // effective per-member targets IS the month target (the sheet's Total row
  // no longer knows the manager's numbers).
  const manualTargetsApplied = manualTargets.size > 0;
  const effectiveTargetSum = round1(
    [...effectiveTargets.values()].reduce((s, t) => (t.target > 0 ? s + t.target : s), 0)
  );
  const monthTarget = manualTargetsApplied
    ? effectiveTargetSum
    : p.cmsMonthTarget || p.monthTarget || 0;
  // the month target is a CMS target — the headline tracks CMS achievement
  const achievementPct = monthTarget ? Math.round((cmsTotal / monthTarget) * 1000) / 10 : 0;

  const kpis: Kpis = {
    monthLabel: p.monthLabel,
    monthTarget,
    achievement: round1(cmsTotal),
    totalSales: round1(allLines),
    awayFromTarget: Math.round((monthTarget - cmsTotal) * 10) / 10,
    achievementPct,
    greenSales: green,
    repeatOrders: yellow,
    dailyAvgSales: Math.round(dailyAvg * 10) / 10,
    dailyAvgCms: Math.round(dailyAvgCms * 10) / 10,
    fixedDailyTarget: p.fixedDailyTarget,
    totalOrders: activeOrders.length,
    deliveredOrders: activeOrders.filter((o) => o.status.toLowerCase() === "delivered").length,
    wipOrders: activeOrders.filter((o) => o.status.toLowerCase() === "wip").length,
    byService,
    bySource,
    byStatus,
    cmsSales: round1(cmsTotal),
    otherSales: round1(otherTotal),
    crossSales: round1(crossTotal),
    // CMS-only slices — the Overview's cards count CMS orders only
    cmsOrders,
    cmsDelivered,
    cmsWip,
    cmsGreen: round1(cmsGreen),
    cmsYellow: round1(cmsYellow),
    cmsQueryOrders,
    cmsQueryRevenue: round1(cmsQueryRevenue),
    cmsBriefOrders,
    cmsBriefRevenue: round1(cmsBriefRevenue),
  };

  // member performance: targets from the dashboard table joined with orders by name
  const perf = new Map<string, MemberPerf>();
  for (const [key, t] of effectiveTargets) {
    const name = t.name;
    perf.set(key, {
      name,
      target: t.target,
      achievement: 0,
      green: 0,
      yellow: 0,
      gap: t.target,
      orders: 0,
      // queries/converted do NOT come from the sales workbook's member table
      // (those counts are cumulative and never reset monthly) — they are
      // filled from the SAA query sheet further down
      queries: 0,
      converted: 0,
      convRatio: 0,
      hasTarget: true,
      queryOrders: 0,
      queryRevenue: 0,
      briefOrders: 0,
      briefRevenue: 0,
      ...emptySplit(),
    });
  }
  for (const o of activeOrders) {
    let key = normName(o.employee);
    if (!perf.has(key)) {
      const hit = [...effectiveTargets.keys()].find((tk) => fuzzyMatch(tk, key));
      if (hit) key = hit;
    }
    const existing = perf.get(key);
    if (existing) {
      existing.achievement += o.amount;
      existing.orders += 1;
      const sp = splitOf(o);
      existing.cmsSales += sp.cms;
      existing.otherSales += sp.other;
      existing.crossSales += sp.cross;
      const f = o.fresh.toLowerCase();
      if (f === "green") existing.green += o.amount;
      else if (f === "yellow") existing.yellow += o.amount;
      if (isQuerySrc(o.source)) {
        existing.queryOrders += 1;
        existing.queryRevenue += o.amount;
      } else if (isBriefSrc(o.source)) {
        existing.briefOrders += 1;
        existing.briefRevenue += o.amount;
      }
    } else {
      const m: MemberPerf = {
        name: o.employee,
        target: 0,
        achievement: o.amount,
        green: o.fresh.toLowerCase() === "green" ? o.amount : 0,
        yellow: o.fresh.toLowerCase() === "yellow" ? o.amount : 0,
        gap: -o.amount,
        orders: 1,
        queries: 0,
        converted: 0,
        convRatio: 0,
        hasTarget: false,
        queryOrders: isQuerySrc(o.source) ? 1 : 0,
        queryRevenue: isQuerySrc(o.source) ? o.amount : 0,
        briefOrders: isBriefSrc(o.source) ? 1 : 0,
        briefRevenue: isBriefSrc(o.source) ? o.amount : 0,
        cmsSales: splitOf(o).cms,
        otherSales: splitOf(o).other,
        crossSales: splitOf(o).cross,
      };
      perf.set(key, m);
    }
  }

  // ── live query numbers from the SAA query sheet ──
  // Every member's queries/converted for this month come from the query log
  // (one row = one query, "Sold" = converted). The query sheet is the CMS
  // team's log, so members there are CMS members even without a target row —
  // a new member who already has queries still gets a table row.
  const q = p.queryStats;
  if (q.tabName) {
    const perKey = new Map<string, { queries: number; converted: number }>();
    for (const [qk, s] of q.members) {
      const hit = perf.has(qk) ? qk : [...perf.keys()].find((pk) => fuzzyMatch(pk, qk));
      if (hit) {
        const t = perKey.get(hit) ?? { queries: 0, converted: 0 };
        t.queries += s.queries;
        t.converted += s.converted;
        perKey.set(hit, t);
      } else {
        perf.set(qk, {
          name: s.name,
          target: 0,
          achievement: 0,
          green: 0,
          yellow: 0,
          gap: 0,
          orders: 0,
          queries: s.queries,
          converted: s.converted,
          convRatio: 0,
          hasTarget: false,
          queryOrders: 0,
          queryRevenue: 0,
          briefOrders: 0,
          briefRevenue: 0,
          ...emptySplit(),
        });
      }
    }
    for (const [hit, t] of perKey) {
      const m = perf.get(hit)!;
      m.queries = t.queries;
      m.converted = t.converted;
    }
  }

  // members added by hand from the dashboard (Individual Performance) are
  // always listed, even before the sheet knows them. If orders/targets exist
  // for the name (exact or close spelling) the real row is already in `perf`
  // and fills in automatically — only genuinely unknown names get a zero row.
  if (edits.addedNames.length) {
    const perfKeys = [...perf.keys()];
    for (const added of edits.addedNames) {
      const aKey = added.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!aKey || edits.removedKeys.has(aKey)) continue;
      const hasData = perfKeys.some((k) => {
        const pKey = k.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        if (pKey === aKey) return true;
        // tolerate a missing "Md." / surname part, but only for long-enough
        // keys so short fragments can't falsely match several members
        return aKey.length >= 6 && (pKey.includes(aKey) || aKey.includes(pKey));
      });
      if (hasData) continue;
      perf.set(aKey, {
        name: added,
        target: 0,
        achievement: 0,
        green: 0,
        yellow: 0,
        gap: 0,
        orders: 0,
        queries: 0,
        converted: 0,
        convRatio: 0,
        hasTarget: false,
        queryOrders: 0,
        queryRevenue: 0,
        briefOrders: 0,
        briefRevenue: 0,
        ...emptySplit(),
        placeholder: true,
      });
    }
  }
  const members = [...perf.values()]
    .map((m) => {
      // the member target is a CMS target — the gap tracks CMS sales only
      m.gap = Math.round((m.target - m.cmsSales) * 10) / 10;
      m.achievement = Math.round(m.achievement * 10) / 10;
      m.convRatio = m.queries ? Math.round((m.converted / m.queries) * 1000) / 1000 : 0;
      m.queryRevenue = Math.round(m.queryRevenue * 10) / 10;
      m.briefRevenue = Math.round(m.briefRevenue * 10) / 10;
      m.cmsSales = round1(m.cmsSales);
      m.otherSales = round1(m.otherSales);
      m.crossSales = round1(m.crossSales);
      return m;
    })
    // top of the list = the best CMS seller (the target is a CMS target);
    // ties and CMS-less members fall back to their all-lines total
    .sort((a, b) => b.cmsSales - a.cmsSales || b.achievement - a.achievement);

  // per-source funnel stats (queries/briefs/repeat orders → sales)
  const srcAgg = new Map<string, { orders: number; revenue: number; delivered: number; wip: number }>();
  for (const o of activeOrders) {
    const src = o.source || "Unknown";
    if (!srcAgg.has(src)) srcAgg.set(src, { orders: 0, revenue: 0, delivered: 0, wip: 0 });
    const a = srcAgg.get(src)!;
    a.orders += 1;
    a.revenue += o.amount;
    const st = o.status.toLowerCase();
    if (st === "delivered") a.delivered += 1;
    else if (st === "wip") a.wip += 1;
  }
  const totalRevenue = activeOrders.reduce((s, o) => s + o.amount, 0) || 1;
  const sourceStats: SourceStat[] = [...srcAgg.entries()]
    .map(([src, a]) => ({
      source: src,
      orders: a.orders,
      revenue: Math.round(a.revenue * 10) / 10,
      delivered: a.delivered,
      wip: a.wip,
      avg: a.orders ? Math.round((a.revenue / a.orders) * 10) / 10 : 0,
      pct: Math.round((a.revenue / totalRevenue) * 1000) / 10,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // overall query → sales funnel — query counts come straight from the query
  // sheet's team totals when its tab was found (robust against member-name
  // fuzzy matching); otherwise the member rows are all we have
  const funnel: FunnelStats = {
    queries: q.tabName ? q.teamQueries : members.reduce((s, m) => s + m.queries, 0),
    converted: q.tabName ? q.teamConverted : members.reduce((s, m) => s + m.converted, 0),
    convRate: 0,
    queryOrders: activeOrders.filter((o) => isQuerySrc(o.source)).length,
    queryRevenue: Math.round(activeOrders.filter((o) => isQuerySrc(o.source)).reduce((s, o) => s + o.amount, 0) * 10) / 10,
    briefOrders: activeOrders.filter((o) => isBriefSrc(o.source)).length,
    briefRevenue: Math.round(activeOrders.filter((o) => isBriefSrc(o.source)).reduce((s, o) => s + o.amount, 0) * 10) / 10,
  };
  funnel.convRate = funnel.queries ? Math.round((funnel.converted / funnel.queries) * 1000) / 1000 : 0;

  // "2026-11" — keys the monthly snapshot. Prefer the sheet's month label;
  // fall back to the month most of the orders belong to.
  const monthCount = new Map<string, number>();
  for (const o of activeOrders) {
    const mk = monthKeyOfDate(o.date);
    if (mk) monthCount.set(mk, (monthCount.get(mk) ?? 0) + 1);
  }
  const majorityMonth = [...monthCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  return {
    monthLabel: kpis.monthLabel,
    monthKey: monthKeyFromLabel(kpis.monthLabel) || majorityMonth,
    sheetTitle: p.sheetTitle,
    fetchedAt: new Date().toISOString(),
    source: p.source,
    orders: activeOrders,
    daily,
    kpis,
    members,
    // the admin-managed CMS Sales Team — the client's team filter, CMS chips
    // and placeholder rows follow this live roster (fallback: built-in list)
    cmsTeam,
    // normalized removed names — the Members UI keeps its static CMS
    // placeholder chips from re-listing them (names only, nothing sensitive)
    removedKeys: [...edits.removedKeys],
    quotes: p.quotes,
    references: p.references,
    guide: p.guide,
    instructions: p.instructions,
    sourceStats,
    funnel,
  };
}

const CACHE_TTL_MS = 5 * 60 * 1000;
/** serve a stale DB copy (and refresh in the background) up to this age */
const STALE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

let parsedCache: { p: ParsedWorkbook; at: number } | null = null;
let parsedFetching: Promise<ParsedWorkbook> | null = null;
let bgRefreshing = false;

/* ---------------- DB-backed parsed-workbook cache ----------------
 * On serverless every COLD instance used to re-download the ~5.5 MB workbook
 * export and re-parse it (multi-second, hard-capped at 25s) before it could
 * answer /api/data — that was the single biggest cold-start cost. The parsed
 * workbook is now mirrored into RosterMeta as one JSON row, so a cold
 * instance restores it with a SINGLE tiny query instead of the download.
 *
 * Freshness rules are unchanged: the in-memory cache and this DB copy share
 * the same 5-minute TTL, and "Sync now" (force) always downloads live and
 * then refreshes the copy. Any failure here degrades to the old live fetch.
 */

const SHEET_CACHE_KEY = "sheet-cache:parsed";
/** bump when ParsedWorkbook's shape changes so stale rows are ignored */
const SHEET_CACHE_SCHEMA = 1;
/** don't store absurd blobs (paranoia cap, ~8 MB) */
const SHEET_CACHE_MAX_BYTES = 8 * 1024 * 1024;

type CachedWorkbook = Omit<ParsedWorkbook, "memberTargets" | "dailyTargets" | "queryStats"> & {
  memberTargets: [string, { target: number; queries: number; converted: number }][];
  dailyTargets: [string, number][];
  queryStats: Omit<QuerySheetStats, "members" | "byDate"> & {
    members: [string, { name: string; queries: number; converted: number }][];
    byDate: [string, { queries: number; sold: number }][];
  };
};

function parsedToCacheJson(p: ParsedWorkbook): string | null {
  try {
    const body: CachedWorkbook = {
      ...p,
      memberTargets: [...p.memberTargets],
      dailyTargets: [...p.dailyTargets],
      queryStats: {
        ...p.queryStats,
        members: [...p.queryStats.members],
        byDate: [...p.queryStats.byDate],
      },
    };
    const json = JSON.stringify({ schema: SHEET_CACHE_SCHEMA, at: Date.now(), body });
    if (json.length > SHEET_CACHE_MAX_BYTES) return null;
    return json;
  } catch {
    return null;
  }
}

function parsedFromCacheJson(raw: string): ParsedWorkbook | null {
  try {
    const j = JSON.parse(raw) as { schema?: number; at?: number; body?: CachedWorkbook };
    if (j.schema !== SHEET_CACHE_SCHEMA || !j.body) return null;
    const b = j.body;
    return {
      ...b,
      memberTargets: new Map(b.memberTargets),
      dailyTargets: new Map(b.dailyTargets),
      queryStats: {
        ...b.queryStats,
        members: new Map(b.queryStats.members),
        byDate: new Map(b.queryStats.byDate),
      },
    };
  } catch {
    return null;
  }
}

/**
 * Read the DB copy of the parsed workbook.
 *   age < TTL (5 min)            → fresh: serve it as-is
 *   TTL ≤ age < STALE_MAX_AGE    → stale: still serve it (instantly!), the
 *                                  caller kicks off a background refresh
 *   older / missing / bad schema → null: caller downloads live
 * Serving a stale copy is safe: orders — the only volatile data — always
 * come from the database, never from this workbook. The sheet-derived parts
 * (targets, quotations, references, instructions) only lag on the FIRST
 * request after a quiet period, and "Sync now" always bypasses the cache.
 */
async function readSheetCache(): Promise<{ p: ParsedWorkbook; stale: boolean } | null> {
  try {
    await ensureSchema();
    const rows = await db.$queryRawUnsafe<Array<{ value: string }>>(
      `SELECT "value" FROM "RosterMeta" WHERE "key" = $1`,
      SHEET_CACHE_KEY,
    );
    const raw = rows?.[0]?.value;
    if (!raw) return null;
    const j = JSON.parse(raw) as { schema?: number; at?: number };
    const age = j.at ? Date.now() - j.at : Number.MAX_SAFE_INTEGER;
    if (j.schema !== SHEET_CACHE_SCHEMA || age >= STALE_MAX_AGE_MS) return null;
    const p = parsedFromCacheJson(raw);
    return p ? { p, stale: age >= CACHE_TTL_MS } : null;
  } catch {
    return null; // DB hiccup / table missing — fall through to the live fetch
  }
}

async function writeSheetCache(p: ParsedWorkbook): Promise<void> {
  try {
    const json = parsedToCacheJson(p);
    if (!json) return;
    await ensureSchema();
    await db.$executeRawUnsafe(
      `INSERT INTO "RosterMeta" ("key", "value") VALUES ($1, $2)
       ON CONFLICT ("key") DO UPDATE SET "value" = $2`,
      SHEET_CACHE_KEY,
      json,
    );
  } catch (e) {
    console.warn("[sheet-cache] store failed (dashboard still served):", (e as Error).message);
  }
}

/**
 * Live download + parse, then mirror into the DB copy — runs in the
 * background while a stale copy is being served. Deduped per instance; a
 * failure keeps the stale copy serving (the next request retries).
 */
async function refreshSheetCacheInBackground(): Promise<void> {
  if (bgRefreshing) return;
  bgRefreshing = true;
  try {
    const p = await fetchAndParse();
    parsedCache = { p, at: Date.now() };
    await writeSheetCache(p);
  } catch {
    /* keep serving the stale copy */
  } finally {
    bgRefreshing = false;
  }
}

async function getParsed(force = false): Promise<ParsedWorkbook> {
  if (!force && parsedCache && Date.now() - parsedCache.at < CACHE_TTL_MS) return parsedCache.p;
  if (parsedFetching) return parsedFetching;
  parsedFetching = (async () => {
    // cold-instance fast path: restore the parsed workbook from the DB copy
    // (one tiny query) instead of re-downloading the whole export. Within the
    // 5-min TTL it is served as-is; up to 6 h old it is served stale while a
    // live refresh runs in the background — the morning first load no longer
    // pays the multi-second workbook download.
    if (!force) {
      const cached = await readSheetCache();
      if (cached) {
        parsedCache = { p: cached.p, at: Date.now() };
        if (cached.stale) void refreshSheetCacheInBackground();
        return cached.p;
      }
    }
    const p = await fetchAndParse();
    parsedCache = { p, at: Date.now() };
    // best-effort mirror for the next cold instance — never blocks the response
    void writeSheetCache(p);
    return p;
  })()
    .finally(() => {
      parsedFetching = null;
    });
  return parsedFetching;
}

/**
 * Admin layers for the dashboard payload — manual targets + CMS team.
 * Both loaders swallow their own DB errors (empty override / built-in team),
 * so a database hiccup degrades to sheet behavior instead of breaking a load.
 */
async function loadAdminLayers(): Promise<{
  manualTargets: Map<string, MemberTargetValue>;
  cmsTeam: string[];
}> {
  const [manualTargets, cmsTeam] = await Promise.all([loadMemberTargets(), loadCmsTeam()]);
  return { manualTargets, cmsTeam };
}

/**
 * Parsed workbook + admin layers in one shot — every caller of
 * getDashboardData/getDashboardDataForOrders shares these so the same DB
 * queries are never repeated inside a single request.
 */
export async function getParsedWithAdminLayers(force = false): Promise<{
  p: ParsedWorkbook;
  manualTargets: Map<string, MemberTargetValue>;
  cmsTeam: string[];
}> {
  const [p, admin] = await Promise.all([getParsed(force), loadAdminLayers()]);
  return { p, manualTargets: admin.manualTargets, cmsTeam: admin.cmsTeam };
}

/** Dashboard assembled from the sheet's own orders (used as the baseline/seed). */
export async function getDashboardData(force = false): Promise<DashboardData> {
  const [p, edits, admin] = await Promise.all([getParsed(force), loadMemberListEdits(), loadAdminLayers()]);
  return computeDashboard(p, p.sheetOrders, edits, admin.manualTargets, admin.cmsTeam);
}

/** Raw sheet orders — used by the "Sync from Sheet" import. */
export async function getSheetOrders(force = false): Promise<SalesOrder[]> {
  const [p, edits] = await Promise.all([getParsed(force), loadMemberListEdits()]);
  return filterRemovedRows(p.sheetOrders, edits.removedKeys);
}

/** Dashboard recomputed with a custom (database-backed) orders list. */
export async function getDashboardDataForOrders(
  orders: SalesOrder[],
  force = false,
  edits?: MemberListEdits
): Promise<DashboardData> {
  const [p, resolvedEdits, admin] = await Promise.all([
    getParsed(force),
    edits ? Promise.resolve(edits) : loadMemberListEdits(),
    loadAdminLayers(),
  ]);
  return computeDashboard(p, orders, resolvedEdits, admin.manualTargets, admin.cmsTeam);
}

/** Sheet-based dashboard, warm cache preferred (legacy helper used by AI routes). */
export async function getCachedDashboardData(): Promise<DashboardData> {
  return getDashboardData();
}
