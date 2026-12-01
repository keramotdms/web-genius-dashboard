/** Sanity check: classification + aggregation against the LIVE production data. */
import { isCmsServiceLine, isCrossSellSource, monthKeyFromLabel, monthKeyOfDate, normalizeService, splitOf } from "../src/lib/service-split";
import type { SalesOrder } from "../src/lib/types";

async function main() {
  // unit-ish checks first
  const checks: Array<[string, boolean]> = [
    ["monthKeyFromLabel(November 2026 Sales Dashboard) === 2026-11", monthKeyFromLabel("November 2026 Sales Dashboard") === "2026-11"],
    ["monthKeyFromLabel(December 2026) === 2026-12", monthKeyFromLabel("December 2026") === "2026-12"],
    ["monthKeyOfDate(2026-11-05) === 2026-11", monthKeyOfDate("2026-11-05") === "2026-11"],
    ["normalizeService(Wordpress) === WordPress", normalizeService("Wordpress") === "WordPress"],
    ["WordPress is CMS", isCmsServiceLine("WordPress") === true],
    ["Shopify is CMS", isCmsServiceLine("Shopify") === true],
    ["Custom Website Development is NOT CMS", isCmsServiceLine("Custom Website Development") === false],
    ["Cross_Sell source detected", isCrossSellSource("Cross_Sell") === true],
    ["Cross Sell (space) detected", isCrossSellSource("Cross Sell") === true],
    ["Conversion/Query is NOT cross-sell", isCrossSellSource("Conversion/Query") === false],
  ];
  let fail = 0;
  for (const [name, ok] of checks) {
    console.log(`${ok ? "PASS" : "FAIL"} — ${name}`);
    if (!ok) fail++;
  }

  // aggregate the live production orders the same way captureSnapshots/computeDashboard will
  const res = await fetch("https://web-genius-dashboard.vercel.app/api/data");
  const json = await res.json();
  const orders = json.data.orders as SalesOrder[];
  let total = 0, cms = 0, other = 0, cross = 0;
  const perMonth = new Map<string, { n: number; total: number }>();
  for (const o of orders) {
    const sp = splitOf(o);
    total += o.amount;
    cms += sp.cms;
    other += sp.other;
    cross += sp.cross;
    const mk = monthKeyOfDate(o.date);
    const g = perMonth.get(mk) ?? { n: 0, total: 0 };
    g.n++; g.total += o.amount;
    perMonth.set(mk, g);
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  console.log("\nLive production data:", orders.length, "orders");
  console.log("  total:", r1(total), "| CMS:", r1(cms), "| Others:", r1(other), "| Cross-sell:", r1(cross));
  console.log("  consistency: cms+others === total →", r1(cms + other) === r1(total));
  for (const [mk, g] of [...perMonth.entries()].sort()) console.log(`  month ${mk}: ${g.n} orders, $${r1(g.total)}`);

  // kpi cross-check
  const k = json.data.kpis;
  console.log("\nSheet kpis.achievement:", k.achievement, "— our total matches:", r1(total) === r1(k.achievement));
  console.log(fail === 0 ? "\nALL CHECKS PASSED" : `\n${fail} CHECKS FAILED`);
  process.exit(fail === 0 ? 0 : 1);
}
main();
