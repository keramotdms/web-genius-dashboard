import * as XLSX from "xlsx";

const path = "/tmp/new_sheet.xlsx";
const wb = XLSX.readFile(path, { dense: false });

const tabName = wb.SheetNames.find((n) => n.includes("CMS (December)"));
if (!tabName) {
  console.log("no CMS December tab");
  process.exit(1);
}
const ws = wb.Sheets[tabName];
const ref = (ws["!ref"] as string) ?? "A1";
const rows = XLSX.utils.sheet_to_json<(string | number | Date | null)[]>(ws, {
  header: 1,
  raw: true,
  defval: null,
  range: `A1:${ref.includes(":") ? ref.split(":")[1] : ref}`,
});

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
function serialToDateStr(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 20000 && v < 80000) {
    return new Date(EXCEL_EPOCH + v * 86400000).toISOString().slice(0, 10);
  }
  return String(v ?? "");
}

console.log(`Tab: "${tabName}" ref=${ref} totalRows=${rows.length}`);
let dataRows = 0;
const byEmp = new Map<string, { queries: number; sold: number; dates: Set<string> }>();
const byDate = new Map<string, number>();
for (let r = 1; r < rows.length; r++) {
  const row = rows[r] ?? [];
  const emp = String(row[1] ?? "").trim();
  const svc = String(row[4] ?? "").trim();
  if (!emp) continue;
  // skip pure-checkbox rows
  if (!svc && !String(row[7] ?? "").trim() && !String(row[8] ?? "").trim() && !String(row[14] ?? "").trim() && !String(row[0] ?? "")) continue;
  if (!String(row[0] ?? "") && !svc) continue;
  dataRows++;
  const date = serialToDateStr(row[0]);
  const status = String(row[14] ?? "").trim();
  const soldBy = String(row[15] ?? "").trim();
  const e = byEmp.get(emp) ?? { queries: 0, sold: 0, dates: new Set<string>() };
  e.queries++;
  if (status.toLowerCase() === "sold" || (soldBy && soldBy.toLowerCase() !== "false")) e.sold++;
  e.dates.add(date);
  byEmp.set(emp, e);
  byDate.set(date, (byDate.get(date) ?? 0) + 1);
}
console.log(`\ndataRows=${dataRows}`);
console.log("\nPer employee:");
for (const [emp, e] of [...byEmp.entries()].sort((a, b) => b[1].queries - a[1].queries)) {
  console.log(`  ${emp}: queries=${e.queries} sold=${e.sold} dates=[${[...e.dates].sort().join(",")}]`);
}
console.log("\nPer date:");
for (const [d, c] of [...byDate.entries()].sort()) console.log(`  ${d}: ${c}`);
