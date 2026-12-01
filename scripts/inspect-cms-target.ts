/**
 * Inspect the Dashboard tab's member tables — including the Total rows —
 * to design the CMS-month-target capture.
 */
import * as XLSX from "xlsx";

const wb = XLSX.readFile("/home/z/my-project/upload/team_sheet.xlsx");
console.log("sheets:", wb.SheetNames);
const dashName = wb.SheetNames.find((n) => /dashboard/i.test(n));
const ws = wb.Sheets[dashName!];
const rows: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });

const s = (v: unknown) => String(v ?? "").trim();
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// find every "Name" header cell and dump the table from there (incl. Total row)
for (let r = 0; r < rows.length; r++) {
  const row = rows[r] ?? [];
  for (let c = 0; c < row.length; c++) {
    if (s(row[c]).toLowerCase() !== "name") continue;
    console.log(`\n=== table @ row ${r + 1}, col ${c + 1} ===`);
    console.log("header:", row.slice(c, c + 12).map((v) => s(v)).join(" | "));
    for (let rr = r + 1; rr < Math.min(rows.length, r + 45); rr++) {
      const rw = rows[rr] ?? [];
      const name = s(rw[c]);
      if (!name) continue;
      const cells = rw.slice(c, c + 12).map((v) => (Number.isFinite(Number(v)) && s(v) !== "" ? String(num(v)) : s(v)));
      console.log(`r${rr + 1}:`, cells.join(" | "));
      if (name.toLowerCase().startsWith("total")) break;
    }
  }
}

// month target block
console.log("\n=== MONTH TARGET / DAILY TARGET block ===");
for (let r = 0; r < Math.min(rows.length, 56); r++) {
  const row = rows[r] ?? [];
  for (let c = 0; c < row.length; c++) {
    const t = s(row[c]).toUpperCase();
    if (t.includes("TARGET") || /^(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\b/.test(t)) {
      console.log(`r${r + 1}c${c + 1}: "${s(row[c])}" → next vals: [${(rows[r + 1] ?? []).slice(c, c + 2).map((v) => s(v))}] [${(rows[r + 2] ?? []).slice(c, c + 2).map((v) => s(v))}]`);
    }
  }
}
