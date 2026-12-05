/**
 * CMS Sales Team roster (provided by the manager).
 * Used by the Members section filter so the team lead can view
 * only the CMS sales members. Matching is punctuation/space tolerant:
 * "Md. Keramot Ali" (sheet) and "Md Keramot Ali" (import) resolve to the same key.
 */
export const CMS_SALES_TEAM: string[] = [
  "Md. Keramot Ali",
  "Shishir Chowdhory",
  "Ashraful Alam",
  "Mubarok Hosen",
  "Tashiba",
  "Asif Ibne Kamal",
  "Srabonti Ghosh Diba",
  "Rakibul Islam",
  "Kaniz Fatema",
  "Rakib Md Osman Faruque",
  "Md. Anisur Rahman",
  "Ishtiak Ahmed",
  "Md Jahidul Hasan",
  "Sharna Cathrina Dias",
  "Shihab Alam Khan",
  "Abir Hasan Akash",
  "Jubeyar",
  "Md. Majedul Islam",
  "Md. Ismail",
  "Meherab Hosen Biplov",
  "Sanjida Rahman Autri",
  "Md. Assaduzzaman",
  "Bodruzzaman Nasim",
  "Elio Costa",
  "Yusuf Ahmed",
  // December 2026 additions (manager-provided). "H.M.F Al Nihal Thamid
  // Noshin" is stored with the SALES SHEET's spelling "HMF Nihal Thahmid" —
  // that is the live identity in the orders/query data, so target and orders
  // merge into one member row instead of splitting in two.
  "Moin Uddin",
  "HMF Nihal Thahmid",
  "Md. Niloy",
];

/** Normalize a person name for comparison: lowercase, strip punctuation, collapse spaces. */
export function normKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Members removed from the team at the manager's request. Seeded into the
 * MemberListChange table on first boot (so they show up in the admin manage
 * list and can be restored from there) and kept here as the built-in
 * fallback: if the database is ever unreachable, these names stay hidden
 * rather than flashing back onto the dashboard.
 * Matching is punctuation tolerant via normKey, so "Md. Rifat Hossain"
 * (sheet spelling) hits the same entry as "Md Rifat Hossain".
 */
export const REMOVED_MEMBERS: string[] = ["Md Rifat Hossain", "Minal Mridha Nayan"];

const REMOVED_KEYS = new Set(REMOVED_MEMBERS.map(normKey));

/** Built-in removed keys — the fallback used when the DB edit list can't load. */
export function builtInRemovedKeys(): Set<string> {
  return new Set(REMOVED_KEYS);
}

/**
 * Drop orders/targets belonging to any name in `removedKeys` (normalized via
 * normKey) from any row list. The key set comes from the admin-managed
 * MemberListChange table (see member-list.ts) — the effective blocklist.
 */
export function filterRemovedRows<T extends { employee?: string; name?: string }>(
  rows: T[],
  removedKeys: ReadonlySet<string>
): T[] {
  return rows.filter(
    (r) =>
      !(r.employee && removedKeys.has(normKey(r.employee))) &&
      !(r.name && removedKeys.has(normKey(r.name)))
  );
}

const CMS_KEYS = new Set(CMS_SALES_TEAM.map(normKey));
for (const k of REMOVED_KEYS) CMS_KEYS.delete(k);

/** True if the given (sheet/import) member name belongs to the CMS sales roster. */
export function isCmsSalesMember(name: string): boolean {
  return CMS_KEYS.has(normKey(name));
}
