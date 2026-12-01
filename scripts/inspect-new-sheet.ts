import * as XLSX from "xlsx";

const path = "/tmp/new_sheet.xlsx";
const wb = XLSX.readFile(path, { dense: false });
console.log(`Total sheets: ${wb.SheetNames.length}`);
wb.SheetNames.forEach((name, i) => {
  const ws = wb.Sheets[name];
  const range = ws["!ref"] || "empty";
  console.log(`${String(i).padStart(3, "0")}  "${name}"  ref=${range}`);
});
