/**
 * The CMS Sales Team roster — DB-backed (CmsTeamMember), admin-managed from
 * the Members tab manage panel. Seeded once from the built-in list on boot
 * (see db.ts seedCmsTeamOnce); afterwards the dashboard API is the source of
 * truth and the built-in CMS_SALES_TEAM array is only the fallback for a DB
 * outage, so the team never flashes empty.
 *
 * Reads are intentionally UNCACHED: every /api/data request loads the team
 * fresh, so a member added from the manage panel shows up for everyone within
 * seconds (the client also refetches right after each admin action).
 */
import { db, ensureSchema } from "./db";
import { normKey, CMS_SALES_TEAM } from "./cms-team";

export interface CmsTeamRow {
  name: string;
  nameKey: string;
}

/** The effective team — DB rows first, built-in list when the DB is down. */
export async function loadCmsTeam(): Promise<string[]> {
  try {
    await ensureSchema();
    const rows = await db.cmsTeamMember.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    if (rows.length === 0) return [...CMS_SALES_TEAM];
    return rows.map((r) => r.name);
  } catch (e) {
    console.error("cms-team: load failed, built-in roster stays in effect:", e);
    return [...CMS_SALES_TEAM];
  }
}

/** Admin panel listing. */
export async function listCmsTeam(): Promise<CmsTeamRow[]> {
  await ensureSchema();
  const rows = await db.cmsTeamMember.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return rows.map((r) => ({ name: r.name, nameKey: r.nameKey }));
}

/**
 * Add a member to the CMS Sales Team. Also registers a MemberListChange
 * "added" row so the name shows in the ALL-members view too (zero row until
 * orders/targets exist) — not just in the CMS filter.
 */
export async function addCmsTeamMember(name: string): Promise<CmsTeamRow> {
  await ensureSchema();
  const clean = String(name ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);
  if (!clean) throw new Error("Member name is required");
  const nameKey = normKey(clean);
  const count = await db.cmsTeamMember.count();
  const row = await db.cmsTeamMember.upsert({
    where: { nameKey },
    create: { name: clean, nameKey, sortOrder: count },
    update: { name: clean },
  });
  await db.memberListChange.upsert({
    where: { nameKey },
    create: { kind: "added", name: clean, nameKey },
    update: { kind: "added", name: clean },
  });
  return { name: row.name, nameKey: row.nameKey };
}

/** Remove a member from the team (their member-list row stays untouched). */
export async function removeCmsTeamMember(nameKey: string): Promise<boolean> {
  await ensureSchema();
  const res = await db.cmsTeamMember.deleteMany({ where: { nameKey } });
  return res.count > 0;
}
