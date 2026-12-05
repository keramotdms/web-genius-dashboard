/**
 * December 2026 member targets — provided by the manager (CMS Sales Team).
 *
 * Seeded ONCE into the MemberTarget table on the first boot after this file
 * ships, guarded by the "member-targets:seed" RosterMeta marker, so a target
 * the admin later edits or clears from the dashboard is never overwritten.
 *
 * Names follow the SALES SHEET's spellings (they must merge with the orders
 * rows by normalized name — e.g. the manager writes "H.M.F Al Nihal Thamid
 * Noshin", the sheet writes "HMF Nihal Thahmid"; the sheet spelling is the
 * live identity in the orders/query data so that one is stored here).
 *
 * "Achieved" from the manager's list is NOT stored — achievement is always
 * computed live from the orders in the database, and the manager's snapshot
 * matched that computed number exactly.
 */
export const TARGET_SEED_MONTH_KEY = "2026-12";
export const TARGET_SEED_MARKER = "member-targets:seed";
export const TARGET_SEED_VERSION = "december-2026";

export const TARGET_SEED_ROWS: Array<{ name: string; target: number }> = [
  { name: "Md. Keramot Ali", target: 4000 },
  { name: "Shishir Chowdhory", target: 3000 },
  { name: "Ashraful Alam", target: 4000 },
  { name: "Mubarok Hosen", target: 2000 },
  { name: "Tashiba", target: 2000 },
  { name: "Asif Ibne Kamal", target: 1000 },
  { name: "Srabonti Ghosh Diba", target: 1000 },
  { name: "Rakibul Islam", target: 1000 },
  { name: "Kaniz Fatema", target: 1500 },
  { name: "Rakib Md Osman Faruque", target: 2500 },
  { name: "Md. Anisur Rahman", target: 2000 },
  { name: "Ishtiak Ahmed", target: 2500 },
  { name: "Md Jahidul Hasan", target: 1500 },
  { name: "Sharna Cathrina Dias", target: 1000 },
  { name: "Shihab Alam Khan", target: 1000 },
  { name: "Abir Hasan Akash", target: 1000 },
  { name: "Jubeyar", target: 3000 },
  { name: "Md. Majedul Islam", target: 2000 },
  { name: "Md. Ismail", target: 2000 },
  { name: "Meherab Hosen Biplov", target: 1000 },
  { name: "Md. Assaduzzaman", target: 1000 },
  { name: "Bodruzzaman Nasim", target: 1000 },
  { name: "Elio Costa", target: 1000 },
  { name: "Yusuf Ahmed", target: 1500 },
  { name: "Moin Uddin", target: 500 },
  { name: "HMF Nihal Thahmid", target: 500 },
  { name: "Md. Niloy", target: 500 },
];
