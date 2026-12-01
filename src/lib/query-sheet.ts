/**
 * The team's query sheet — "SAA Query Sheet 2026-2027" (a separate Google
 * workbook from the sales workbook). Every department logs its inbox queries
 * there row by row; the CMS team's tab ("CMS (December) 2026", …) is the
 * source of truth for the dashboard's query numbers:
 *
 *   one row  = one query (Employee Name = who handled it)
 *   "Conversation Status" = Sold  → converted (credited to "Sold by", or the
 *                                   row's own employee when that cell is empty)
 *
 * The sales workbook's member table only carries cumulative query counts the
 * manager no longer resets monthly, so the dashboard reads its live
 * queries/converted from here instead.
 *
 * Fetched tab-by-tab through Google's gviz JSON endpoint — the workbook's
 * full xlsx export is ~40 MB (every department logs there), far too heavy to
 * download and parse on a serverless function.
 */

const QUERY_SHEET_ID = "1HOuWeA-68TIGD22AuL3nn6TCCQeiEhkakYnvWzHjYSc";
const GVIZ_BASE = `https://docs.google.com/spreadsheets/d/${QUERY_SHEET_ID}/gviz/tq`;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export interface QueryMemberStats {
  /** the sheet's own spelling of the member's name */
  name: string;
  queries: number;
  converted: number;
}

export interface QuerySheetStats {
  /** the tab the numbers came from — "" when the sheet has no tab for the month */
  tabName: string;
  /** normName key → member stats */
  members: Map<string, QueryMemberStats>;
  teamQueries: number;
  teamConverted: number;
  /** "2026-12-01" → { queries, sold } — per-day query counts */
  byDate: Map<string, { queries: number; sold: number }>;
}

/** Same normalization as sheet-data's normName (kept local to avoid a cycle). */
function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.\-,_'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function emptyStats(): QuerySheetStats {
  return {
    tabName: "",
    members: new Map(),
    teamQueries: 0,
    teamConverted: 0,
    byDate: new Map(),
  };
}

/** Tab names to try for a month key, in order — the sheet mixes full and
 *  3-letter month names ("CMS (December) 2026" but "CMS (Aug) 2026"). */
function tabCandidates(monthKey: string): string[] {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const full = MONTHS[m - 1];
  if (!full || !y) return [];
  const abbr = full.slice(0, 3);
  return [...new Set([`CMS (${full}) ${y}`, `CMS (${abbr}) ${y}`, `CMS (${full})`, `CMS ${full} ${y}`])];
}

/** "Date(2026,11,1)" → "2026-12-01" (gviz months are 0-indexed). */
function gvizDateKey(v: unknown): string {
  if (typeof v !== "string") return "";
  const m = /^Date\((\d+),(\d+),(\d+)\)/.exec(v);
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]) + 1;
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

interface GvizRow {
  c?: (null | { v?: unknown; f?: string })[];
}

/**
 * Parse one gviz JSON response into the tab's query rows. Returns null when
 * the response is not a valid table (missing tab / error / foreign layout).
 * Rows are filtered to the wanted month right here — a copied-over tab that
 * still carries an older month's rows must not graft stale queries on.
 */
function parseGvizRows(text: string, monthKey: string): { date: string; employee: string; seller: string; sold: boolean }[] | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let json: { status?: string; table?: { cols?: { label?: string }[]; rows?: GvizRow[] } };
  try {
    json = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (json.status === "error" || !json.table?.rows) return null;

  // locate the columns by header label, fall back to the layout we know
  const cols = json.table.cols ?? [];
  const findCol = (test: (label: string) => boolean, fallback: number) => {
    const idx = cols.findIndex((c) => typeof c?.label === "string" && test(c.label.toLowerCase()));
    return idx >= 0 ? idx : fallback;
  };
  const dateC = findCol((l) => l === "date", 0);
  const empC = findCol((l) => l.includes("employee") && l.includes("name"), 1);
  const statusC = findCol((l) => l.includes("conversation status"), 14);
  const soldByC = findCol((l) => l === "sold by", 15);

  const out: { date: string; employee: string; seller: string; sold: boolean }[] = [];
  for (const row of json.table.rows) {
    const cells = row?.c ?? [];
    const emp = typeof cells[empC]?.v === "string" ? (cells[empC]!.v as string).trim() : "";
    if (!emp || /^employee/i.test(emp)) continue; // data rows only — no header/blank repeats
    const date = gvizDateKey(cells[dateC]?.v);
    if (!date || date.slice(0, 7) !== monthKey) continue; // other-month / stale copied rows
    const status = typeof cells[statusC]?.v === "string" ? (cells[statusC]!.v as string).trim() : "";
    const soldBy = typeof cells[soldByC]?.v === "string" ? (cells[soldByC]!.v as string).trim() : "";
    out.push({
      date,
      employee: emp,
      seller: soldBy || emp,
      sold: status.toLowerCase() === "sold",
    });
  }
  return out;
}

/**
 * The month's CMS query stats from the query sheet. Never throws — a missing
 * tab or a network failure yields empty stats (the dashboard shows 0 queries
 * rather than the stale cumulative counts).
 */
export async function fetchQueryStats(monthKey: string): Promise<QuerySheetStats> {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return emptyStats();
  for (const tab of tabCandidates(monthKey)) {
    try {
      const res = await fetch(`${GVIZ_BASE}?tqx=out:json&headers=1&sheet=${encodeURIComponent(tab)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) continue;
      const rows = parseGvizRows(await res.text(), monthKey);
      if (!rows) continue; // not this tab — try the next name candidate

      const stats = emptyStats();
      stats.tabName = tab;
      for (const r of rows) {
        stats.teamQueries += 1;
        if (r.sold) stats.teamConverted += 1;

        const key = normName(r.employee);
        const e = stats.members.get(key) ?? { name: r.employee, queries: 0, converted: 0 };
        e.queries += 1;
        stats.members.set(key, e);

        if (r.sold) {
          // credit the sale to the seller ("Sold by"), who may differ from
          // the member who logged the query
          const sKey = normName(r.seller);
          const s = stats.members.get(sKey) ?? { name: r.seller, queries: 0, converted: 0 };
          s.converted += 1;
          stats.members.set(sKey, s);
        }

        const d = stats.byDate.get(r.date) ?? { queries: 0, sold: 0 };
        d.queries += 1;
        if (r.sold) d.sold += 1;
        stats.byDate.set(r.date, d);
      }
      return stats;
    } catch {
      /* network hiccup on this candidate — try the next name */
    }
  }
  return emptyStats();
}
