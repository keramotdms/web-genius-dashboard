/**
 * Which month does the Dashboard CMS table actually reference?
 * 1) read cell formulas of the CMS table (target/achievement/queries columns)
 * 2) compute the November tab's own CMS sums for comparison
 */
import * as XLSX from "xlsx";

const wb = XLSX.readFile("/home/z/my-project/upload/team_sheet.xlsx");

// 1) formulas in the Dashboard tab CMS table
const dash = wb.Sheets["Sales Dashboard"];
console.log("=== CMS table formulas (row 60 = first member, row 110 = Total) ===");
for (const addr of ["G60", "J60", "M60", "P60", "S60", "V60", "Y60", "AB60", "G110", "J110", "V110", "Y110", "G13", "J13", "M13", "R13", "X13"]) {
  const cell = dash[addr] as XLSX.CellObject | undefined;
  console.log(`${addr}: value=${JSON.stringify(cell?.v)} formula=${cell?.f ? JSON.stringify(cell.f) : "(none)"}`);
}

// 2) November tab sums
const nov = wb.Sheets["November 2026 Sales Data"];
const rows: unknown[][] = XLSX.utils.sheet_to_json(nov, { header: 1, defval: null });
const str = (v: unknown) => String(v ?? "").trim();
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const CMS = ["wordpress", "wix", "shopify", "squarespace", "webflow"];
let total = 0, cms = 0, n = 0, dates = new Set<string>();
for (const row of rows) {
  const emp = str(row?.[1]);
  if (!emp) continue;
  const key = emp.toLowerCase();
  if (key.includes("employee") || /(^|\s)name(\s|$)/.test(key) || key.startsWith("total")) continue;
  const service = str(row?.[8]) || "Other";
  const amount = num(row?.[10]);
  total += amount;
  n++;
  const d = str(row?.[3]);
  if (d) dates.add(d.slice(0, 7));
  if (CMS.some((p) => service.toLowerCase().startsWith(p))) cms += amount;
}
console.log(`\n=== November tab: orders=${n} total=${Math.round(total * 10) / 10} cms=${Math.round(cms * 10) / 10} monthKeys=${[...dates].join(",")}`);
