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
];

/** Normalize a person name for comparison: lowercase, strip punctuation, collapse spaces. */
export function normKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Members removed from the team at the manager's request. They stay out of
 * every dashboard surface — member lists, KPIs, the Orders tab and the CMS
 * filter — even though their old sheet rows keep coming back with every
 * "Sync from Sheet" (the sheet itself is not editable from here).
 * Matching is punctuation tolerant via normKey, so "Md. Rifat Hossain"
 * (sheet spelling) hits the same blocklist entry as "Md Rifat Hossain".
 */
export const REMOVED_MEMBERS: string[] = ["Md Rifat Hossain", "Minal Mridha Nayan"];

const REMOVED_KEYS = new Set(REMOVED_MEMBERS.map(normKey));

/** True if this person was removed from the team and must not appear anywhere. */
export function isRemovedMember(name: string): boolean {
  return REMOVED_KEYS.has(normKey(name));
}

/** Drop orders/targets belonging to removed members from any row list. */
export function filterRemovedRows<T extends { employee?: string; name?: string }>(rows: T[]): T[] {
  return rows.filter((r) => !(r.employee && isRemovedMember(r.employee)) && !(r.name && isRemovedMember(r.name)));
}

const CMS_KEYS = new Set(CMS_SALES_TEAM.map(normKey));
for (const k of REMOVED_KEYS) CMS_KEYS.delete(k);

/** True if the given (sheet/import) member name belongs to the CMS sales roster. */
export function isCmsSalesMember(name: string): boolean {
  return CMS_KEYS.has(normKey(name));
}
