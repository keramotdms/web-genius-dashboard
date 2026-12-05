/**
 * Admin-managed member targets (Members tab manage panel).
 *
 * The manager sets each member's monthly target from the dashboard instead
 * of editing the sheet. One row per member (nameKey = normKey); the stored
 * value OVERRIDES the sheet's CMS-table target everywhere the dashboard
 * shows a target, and with any override present the month target becomes
 * the sum of the effective per-member targets (manual first, sheet fallback).
 *
 * Reads are intentionally UNCACHED — every /api/data request reads this tiny
 * table fresh, which is what makes a target change appear within seconds.
 * monthKey is bookkeeping (which month the value was set for); the value
 * applies to whatever month the dashboard currently covers.
 */
import { db, ensureSchema } from "./db";
import { normKey } from "./cms-team";

export interface MemberTargetValue {
  /** display name as the admin typed it */
  name: string;
  target: number;
}

/** nameKey → target value. Never throws — DB trouble falls back to sheet targets. */
export async function loadMemberTargets(): Promise<Map<string, MemberTargetValue>> {
  try {
    await ensureSchema();
    const rows = await db.memberTarget.findMany();
    const map = new Map<string, MemberTargetValue>();
    for (const r of rows) {
      if (!(Number(r.target) > 0)) continue;
      map.set(r.nameKey, { name: r.name, target: Number(r.target) });
    }
    return map;
  } catch (e) {
    console.error("member-targets: load failed, sheet targets stay in effect:", e);
    return new Map();
  }
}

export interface TargetRow {
  name: string;
  nameKey: string;
  target: number;
  monthKey: string;
  updatedAt: string;
}

/** Admin panel listing — every stored override with its month stamp. */
export async function listMemberTargets(): Promise<TargetRow[]> {
  await ensureSchema();
  const rows = await db.memberTarget.findMany({ orderBy: [{ name: "asc" }] });
  return rows.map((r) => ({
    name: r.name,
    nameKey: r.nameKey,
    target: Number(r.target),
    monthKey: r.monthKey,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/** Clean + validate one UI input. Throws with a friendly message on bad input. */
function cleanTargetInput(name: string, target: unknown): { name: string; nameKey: string; target: number } {
  const clean = String(name ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);
  if (!clean) throw new Error("Member name is required");
  const t = typeof target === "number" ? target : parseFloat(String(target ?? "").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(t) || t <= 0) throw new Error(`Target for "${clean}" must be greater than 0`);
  if (t > 10_000_000) throw new Error(`Target for "${clean}" is too large`);
  return { name: clean, nameKey: normKey(clean), target: Math.round(t * 100) / 100 };
}

/**
 * Upsert one or many targets in one go (the bulk-paste path sends the whole
 * list). monthKey stamps the rows with the dashboard month they were set for.
 */
export async function setMemberTargets(
  items: Array<{ name: string; target: unknown }>,
  monthKey = ""
): Promise<number> {
  await ensureSchema();
  if (!Array.isArray(items) || items.length === 0) throw new Error("No targets given");
  if (items.length > 200) throw new Error("Too many rows in one save (max 200)");
  const clean = items.map((i) => cleanTargetInput(i?.name, i?.target));
  const mk = /^(\d{4})-(\d{2})$/.test(monthKey || "") ? monthKey : "";
  for (const c of clean) {
    await db.memberTarget.upsert({
      where: { nameKey: c.nameKey },
      create: { name: c.name, nameKey: c.nameKey, target: c.target, monthKey: mk },
      update: { name: c.name, target: c.target, monthKey: mk },
    });
  }
  return clean.length;
}

/** Clear an override — the member falls back to the sheet's target (if any). */
export async function clearMemberTarget(nameKey: string): Promise<boolean> {
  await ensureSchema();
  const res = await db.memberTarget.deleteMany({ where: { nameKey } });
  return res.count > 0;
}
