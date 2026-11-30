/**
 * Admin-managed member list edits (Individual Performance section).
 *
 * The manager can add or remove members from the dashboard UI:
 *   - "removed" — laid off / resigned. The name disappears from every list
 *     and their orders stop counting toward KPIs, surviving every sheet
 *     re-sync (the sheet itself can't be edited from here).
 *   - "added"   — a new member typed in by hand. Always listed, even before
 *     the sheet has any rows for them; the moment orders or targets exist
 *     for the name, the real performance shows up in their row.
 *
 * One row per normalized name (nameKey) — a name can't be both added and
 * removed; re-adding a removed member just flips their row to "added".
 */
import { db, ensureSchema } from "./db";
import { normKey, REMOVED_MEMBERS } from "./cms-team";

export type MemberListKind = "added" | "removed";

export interface MemberChangeRow {
  name: string;
  nameKey: string;
  kind: MemberListKind;
  createdAt: string;
}

/** The filtered/injected view of member-list edits used by the data layer. */
export interface MemberListEdits {
  /** normalized names hidden from every list (orders stop counting too) */
  removedKeys: Set<string>;
  /** display names always listed, even with no sheet data yet */
  addedNames: string[];
}

/** Static fallback when the database is unreachable — the pre-DB removals. */
const STATIC_EDITS: MemberListEdits = {
  removedKeys: new Set(REMOVED_MEMBERS.map(normKey)),
  addedNames: [],
};

export async function listMemberChanges(): Promise<MemberChangeRow[]> {
  await ensureSchema();
  const rows = await db.memberListChange.findMany({
    orderBy: [{ createdAt: "desc" }],
  });
  return rows.map((r) => ({
    name: r.name,
    nameKey: r.nameKey,
    kind: r.kind === "removed" ? "removed" : "added",
    createdAt: r.createdAt.toISOString(),
  }));
}

/**
 * The edits applied to every dashboard read. Falls back to the built-in
 * removals when the database can't be reached, so a DB hiccup never makes a
 * removed member flash back onto the dashboard.
 */
export async function loadMemberListEdits(): Promise<MemberListEdits> {
  try {
    const rows = await listMemberChanges();
    const edits: MemberListEdits = { removedKeys: new Set(), addedNames: [] };
    for (const r of rows) {
      if (r.kind === "removed") edits.removedKeys.add(r.nameKey);
      else edits.addedNames.push(r.name);
    }
    return edits;
  } catch (e) {
    console.error("member-list: edits unavailable, using built-in removals:", e);
    return STATIC_EDITS;
  }
}

/** "Md. Keramot Ali" and "Md Keramot Ali" normalize to the same person. */
export function memberNameKey(name: string): string {
  return normKey(name);
}

/** Add a member by hand (or flip an existing row to "added" — un-removes). */
export async function addMemberChange(name: string): Promise<MemberChangeRow> {
  await ensureSchema();
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!clean) throw new Error("Member name is required");
  const row = await db.memberListChange.upsert({
    where: { nameKey: memberNameKey(clean) },
    create: { kind: "added", name: clean, nameKey: memberNameKey(clean) },
    update: { kind: "added", name: clean },
  });
  return { name: row.name, nameKey: row.nameKey, kind: "added", createdAt: row.createdAt.toISOString() };
}

/** Remove a member (laid off / resigned) — hides them and their orders. */
export async function removeMemberChange(name: string): Promise<MemberChangeRow> {
  await ensureSchema();
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!clean) throw new Error("Member name is required");
  const row = await db.memberListChange.upsert({
    where: { nameKey: memberNameKey(clean) },
    create: { kind: "removed", name: clean, nameKey: memberNameKey(clean) },
    update: { kind: "removed", name: clean },
  });
  return { name: row.name, nameKey: row.nameKey, kind: "removed", createdAt: row.createdAt.toISOString() };
}

/** Undo an add/remove: the row is deleted and sheet data flows back. */
export async function deleteMemberChange(nameKey: string): Promise<boolean> {
  await ensureSchema();
  const res = await db.memberListChange.deleteMany({ where: { nameKey } });
  return res.count > 0;
}
