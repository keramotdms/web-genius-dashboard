/** Pre-check: does the December tab's CMS order sum match the sheet's CMS table Total row? */
import * as XLSX from "xlsx";

const wb = XLSX.readFile("/home/z/my-project/upload/team_sheet.xlsx");
const ws = wb.Sheets["December 2026 Sales Data"];
const rows: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
const str = (v: unknown) => String(v ?? "").trim();
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const CMS = ["wordpress", "wix", "shopify", "squarespace", "webflow"];

let total = 0, cms = 0, green = 0, yellow = 0, n = 0, cmsN = 0;
let cmsQueryRev = 0, cmsQueryN = 0, cmsBriefRev = 0, cmsBriefN = 0;
let cmsDelivered = 0, cmsWip = 0;
const byService: Record<string, number> = {};
const bySource: Record<string, number> = {};
for (const row of rows) {
  const emp = str(row?.[1]);
  if (!emp) continue;
  const key = emp.toLowerCase();
  if (key.includes("employee") || /(^|\s)name(\s|$)/.test(key) || key.startsWith("total")) continue;
  const service = str(row?.[8]) || "Other";
  const status = str(row?.[9]);
  const amount = num(row?.[10]);
  const fresh = str(row?.[11]).toLowerCase();
  const source = str(row?.[4]);
  total += amount;
  n++;
  const isCms = CMS.some((p) => service.toLowerCase().startsWith(p));
  if (isCms) {
    cms += amount;
    cmsN++;
    if (fresh === "green") green += amount;
    else if (fresh === "yellow") yellow += amount;
    if (/query/i.test(source)) { cmsQueryRev += amount; cmsQueryN++; }
    else if (/brief|invitation/i.test(source)) { cmsBriefRev += amount; cmsBriefN++; }
    const st = status.toLowerCase();
    if (st === "delivered") cmsDelivered++;
    else if (st === "wip") cmsWip++;
    const svc = service.toLowerCase().startsWith("word") ? "WordPress" : service;
    byService[svc] = (byService[svc] ?? 0) + amount;
    bySource[source || "Unknown"] = (bySource[source || "Unknown"] ?? 0) + amount;
  }
}
console.log({ orders: n, total: Math.round(total * 10) / 10, cmsOrders: cmsN, cms: Math.round(cms * 10) / 10, cmsGreen: Math.round(green * 10) / 10, cmsYellow: Math.round(yellow * 10) / 10, cmsDelivered, cmsWip, cmsQueryRev: Math.round(cmsQueryRev * 10) / 10, cmsQueryN, cmsBriefRev: Math.round(cmsBriefRev * 10) / 10, cmsBriefN });
console.log("byService:", byService);
console.log("bySource:", bySource);
console.log("sheet CMS table Total row: target 56500, achievement 12024.8, green 7624.8, yellow 4400, queries 242, converted 53");
