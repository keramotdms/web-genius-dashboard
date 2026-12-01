import * as XLSX from "xlsx";

const path = process.argv[2] || "/tmp/new_sheet.xlsx";
const target = process.argv[3] || "";
const maxRows = Number(process.argv[4] || 60);
const maxCols = Number(process.argv[5] || 22);

const wb = XLSX.readFile(path);
const name = wb.SheetNames.find((n) => n.toLowerCase().includes(target.toLowerCase()));
if (!name) {
  console.log(`No sheet matching "${target}".`);
  process.exit(1);
}
const ws = wb.Sheets[name];
const ref = (ws["!ref"] as string) ?? "A1";
console.log(`=== "${name}" ref=${ref} ===`);
const rows = XLSX.utils.sheet_to_json<(string | number | Date | null)[]>(ws, {
  header: 1,
  raw: true,
  defval: null,
  range: `A1:${ref.includes(":") ? ref.split(":")[1] : ref}`,
});
for (let r = 0; r < Math.min(rows.length, maxRows); r++) {
  const row = rows[r] ?? [];
  const cells: string[] = [];
  for (let c = 0; c < Math.min(row.length, maxCols); c++) {
    const v = row[c];
    if (v === null || v === undefined || v === "") continue;
    let s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
    if (s.length > 28) s = s.slice(0, 27) + "…";
    cells.push(`${XLSX.utils.encode_cell({ r, c })}=${s}`);
  }
  if (cells.length) console.log(`r${String(r + 1).padStart(3)}: ${cells.join(" | ")}`);
}
