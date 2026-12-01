/**
 * Monthly snapshots — the dashboard's own history database.
 *
 * Every month the sales sheet covers is stored here as raw order rows (+
 * per-member targets). Captures happen automatically whenever orders flow in
 * from the sheet, so when the sheet flips to the next month and its rows
 * replace the current ones, the finished month stays here forever. Past
 * months are then served from these snapshots — no manual dashboard sheet
 * needed, the raw rows are filtered/aggregated at read time.
 *
 * Write strategy (cheap + idempotent):
 *   - orders are grouped by the month of their date (a read can hold two
 *     months while the sheet is flipping over);
 *   - a content signature skips rewrites of unchanged months;
 *   - member targets are only applied to the month the sheet currently
 *     covers; a protective re-capture of an outgoing month keeps the
 *     targets already stored for it.
 */
import { db, ensureSchema } from "./db";
import { normKey } from "./cms-team";
import {
  labelFromMonthKey,
  monthKeyFromLabel,
  monthKeyOfDate,
  round1,
  splitOf,
} from "./service-split";
import type { MonthDetail, MonthMemberRow, MonthSummary, SalesOrder } from "./types";

export interface SnapshotTargets {
  /** nameKey → display name + monthly target */
  [nameKey: string]: { name: string; target: number };
}

export interface CaptureOptions {
  /** the month the sheet data covers ("2026-11") — targets apply to it only.
   *  Preferred; falls back to parsing monthLabel when missing. */
  monthKey?: string;
  /** the sheet's month label — used as the snapshot's display label when it
   *  actually names a month ("November 2026"), ignored for "This Month" */
  monthLabel?: string;
  /** member targets known for the sheet's month (from the dashboard table) */
  targets?: SnapshotTargets;
}

/** Build the snapshot target map from the dashboard's MemberPerf rows. */
export function targetsFromMembers(members: { name: string; target: number; hasTarget: boolean }[]): SnapshotTargets {
  const t: SnapshotTargets = {};
  for (const m of members) {
    if (m.hasTarget && m.target > 0) t[normKey(m.name)] = { name: m.name, target: m.target };
  }
  return t;
}

interface StoredMemberTarget {
  name: string;
  target: number;
}

function ordersSignature(rows: SalesOrder[]): string {
  return rows
    .map((o) =>
      [o.employee, o.date, o.source, o.profile, o.clientId, o.orderNo, o.service, o.status, o.amount, o.fresh].join("\u0001")
    )
    .sort()
    .join("\u0002");
}

/** Split totals for a set of rows (the snapshot summary columns). */
function totalsOf(rows: SalesOrder[]) {
  let total = 0;
  let cms = 0;
  let other = 0;
  let cross = 0;
  for (const o of rows) {
    const s = splitOf(o);
    total += o.amount;
    cms += s.cms;
    other += s.other;
    cross += s.cross;
  }
  return { totalSales: round1(total), cmsSales: round1(cms), otherSales: round1(other), crossSales: round1(cross) };
}

/**
 * Store the given orders as one snapshot per month (usually just the sheet's
 * current month). Never throws into the caller's path — a snapshot failure
 * must not break a dashboard load or a sync; it only means history misses
 * this pass.
 */
export async function captureSnapshots(orders: SalesOrder[], opts: CaptureOptions = {}): Promise<void> {
  try {
    await ensureSchema();
    const sheetMonthKey = opts.monthKey || monthKeyFromLabel(opts.monthLabel || "");
    // a real label only when it names a month — "This Month" is not a label
    const sheetLabel = monthKeyFromLabel(opts.monthLabel || "") ? (opts.monthLabel || "").trim() : "";

    // group rows by the month of their order date
    const groups = new Map<string, SalesOrder[]>();
    for (const o of orders) {
      const mk = monthKeyOfDate(o.date);
      if (!mk) continue; // undated rows have no month to belong to
      const g = groups.get(mk);
      if (g) g.push(o);
      else groups.set(mk, [o]);
    }

    for (const [monthKey, rows] of groups) {
      const signature = ordersSignature(rows);
      const existing = await db.monthlySnapshot.findUnique({ where: { monthKey } });

      // merge targets: sheet targets only for the sheet's own month, otherwise
      // keep whatever is already stored (protective capture of an old month)
      let targetsJson = existing?.targetsJson || "{}";
      if (sheetMonthKey === monthKey && opts.targets) {
        targetsJson = JSON.stringify(opts.targets);
      }

      // label: keep the stored one, else the sheet's label, else derive it
      const monthLabel = existing?.monthLabel || sheetLabel || labelFromMonthKey(monthKey);

      // nothing changed — skip the rewrite (the common case: every dashboard
      // load with an unchanged month lands here)
      if (
        existing &&
        existing.signature === signature &&
        existing.targetsJson === targetsJson &&
        existing.monthLabel === monthLabel
      ) {
        continue;
      }

      const totals = totalsOf(rows);
      const payload = {
        monthKey,
        monthLabel,
        ordersCount: rows.length,
        ...totals,
        ordersJson: JSON.stringify(rows),
        targetsJson,
        signature,
      };
      await db.monthlySnapshot.upsert({
        where: { monthKey },
        create: payload,
        update: payload,
      });
      console.log(`[monthly-store] snapshot ${monthKey}: ${rows.length} orders, $${totals.totalSales} stored`);
    }
  } catch (e) {
    console.error("[monthly-store] capture failed (history stays as-is):", e);
  }
}

/** All stored months, newest first (summary only — no raw rows). */
export async function listMonthSummaries(): Promise<MonthSummary[]> {
  await ensureSchema();
  const rows = await db.monthlySnapshot.findMany({
    orderBy: [{ monthKey: "desc" }],
    select: {
      monthKey: true,
      monthLabel: true,
      ordersCount: true,
      totalSales: true,
      cmsSales: true,
      otherSales: true,
      crossSales: true,
      syncedAt: true,
    },
  });
  return rows.map((r) => ({
    monthKey: r.monthKey,
    monthLabel: r.monthLabel || labelFromMonthKey(r.monthKey),
    ordersCount: r.ordersCount,
    totalSales: round1(r.totalSales),
    cmsSales: round1(r.cmsSales),
    otherSales: round1(r.otherSales),
    crossSales: round1(r.crossSales),
    syncedAt: r.syncedAt.toISOString(),
  }));
}

/**
 * Per-member numbers for one stored month — recomputed from the stored raw
 * rows at read time, so classifier improvements also fix history retroactively.
 * Members with a stored target but zero rows are listed too (zero row), same
 * philosophy as the live dashboard. The target is a CMS target, so gap =
 * target − cmsSales and the list leads with the best CMS seller.
 */
export async function getMonthDetail(monthKey: string): Promise<MonthDetail | null> {
  await ensureSchema();
  const snap = await db.monthlySnapshot.findUnique({ where: { monthKey } });
  if (!snap) return null;

  let rows: SalesOrder[] = [];
  try {
    rows = JSON.parse(snap.ordersJson) as SalesOrder[];
  } catch {
    rows = [];
  }

  let targets: Record<string, StoredMemberTarget> = {};
  try {
    targets = JSON.parse(snap.targetsJson) as Record<string, StoredMemberTarget>;
  } catch {
    targets = {};
  }
  const targetKeys = Object.keys(targets);

  // group rows per member (punctuation-tolerant key) with the split totals
  const perf = new Map<
    string,
    { name: string; totalSales: number; cmsSales: number; otherSales: number; crossSales: number; orders: number }
  >();
  for (const o of rows) {
    const key = normKey(o.employee);
    const s = splitOf(o);
    const m = perf.get(key);
    if (m) {
      m.totalSales += o.amount;
      m.cmsSales += s.cms;
      m.otherSales += s.other;
      m.crossSales += s.cross;
      m.orders += 1;
    } else {
      perf.set(key, {
        name: o.employee,
        totalSales: o.amount,
        cmsSales: s.cms,
        otherSales: s.other,
        crossSales: s.cross,
        orders: 1,
      });
    }
  }

  // attach targets: exact key first, then a tolerant contains-match (a
  // missing "Md." should not lose a member their target in history)
  const usedTargets = new Set<string>();
  const members: MonthMemberRow[] = [];
  const allKeys = new Set<string>([...perf.keys(), ...targetKeys]);
  for (const key of allKeys) {
    const p = perf.get(key);
    let tKey = targets[key] ? key : "";
    if (!tKey) {
      tKey =
        targetKeys.find(
          (tk) =>
            !usedTargets.has(tk) &&
            key.length >= 6 &&
            tk.length >= 6 &&
            (key.includes(tk) || tk.includes(key))
        ) || "";
    }
    if (tKey) usedTargets.add(tKey);
    const t = tKey ? targets[tKey] : undefined;
    const name = t?.name || p?.name || key.replace(/\b\w/g, (c) => c.toUpperCase());
    const totalSales = round1(p?.totalSales ?? 0);
    const cmsSales = round1(p?.cmsSales ?? 0);
    const hasTarget = !!t && Number(t.target) > 0;
    members.push({
      name,
      target: hasTarget ? Number(t!.target) : 0,
      hasTarget,
      totalSales,
      cmsSales,
      otherSales: round1(p?.otherSales ?? 0),
      crossSales: round1(p?.crossSales ?? 0),
      orders: p?.orders ?? 0,
      // the target is a CMS target — the gap is target − CMS sales
      gap: hasTarget ? round1(Number(t!.target) - cmsSales) : 0,
    });
  }

  // best CMS seller first — the same ranking the live dashboard uses
  members.sort((a, b) => b.cmsSales - a.cmsSales || b.totalSales - a.totalSales);

  return {
    monthKey: snap.monthKey,
    monthLabel: snap.monthLabel || labelFromMonthKey(snap.monthKey),
    ordersCount: snap.ordersCount,
    totalSales: round1(snap.totalSales),
    cmsSales: round1(snap.cmsSales),
    otherSales: round1(snap.otherSales),
    crossSales: round1(snap.crossSales),
    syncedAt: snap.syncedAt.toISOString(),
    members,
  };
}
