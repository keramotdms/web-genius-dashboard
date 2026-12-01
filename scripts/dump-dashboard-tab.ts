/**
 * Dump Dashboard tab: top block (rows 1-57), the CMS table tail (rows 100-117)
 * and the Total table tail — full width, to locate MONTH TARGET, queries
 * columns and the Total rows.
 */
import * as XLSX from "xlsx";

const wb = XLSX.readFile("/home/z/my-project/upload/team_sheet.xlsx");
const ws = wb.Sheets["Sales Dashboard"];
const rows: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });

const cell = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s === "" ? "·" : s;
};
const dump = (r0: number, r1: number, c0 = 0, c1 = 30) => {
  for (let r = r0 - 1; r < r1; r++) {
    const row = rows[r] ?? [];
    const cells = row.slice(c0, c1).map(cell).join(" | ");
    if (cells.replace(/·/g, "").replace(/ \| /g, "").trim() === "") continue;
    console.log(`r${r + 1}:`, cells);
  }
};

console.log("=== rows 1-30 (top block) ===");
dump(1, 30);
console.log("\n=== rows 30-58 ===");
dump(30, 58);
console.log("\n=== rows 100-118 (CMS table tail) ===");
dump(100, 118);
console.log("\n=== rows 160-175 (Total table tail) ===");
dump(160, 175);
