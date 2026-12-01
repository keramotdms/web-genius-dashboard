/* Local verification: the parser must pick the December tab and produce the
 * expected dashboard numbers. Run: npx tsx scripts/test-december-parse.ts */
import { getDashboardData } from "../src/lib/sheet-data";
import { monthKeyOfDate } from "../src/lib/service-split";

async function main() {
  const data = await getDashboardData(true);
  const k = data.kpis;

  console.log("monthLabel:", data.monthLabel);
  console.log("monthKey:  ", data.monthKey);
  console.log("sheetTitle:", data.sheetTitle, "| source:", data.source);
  console.log(
    `orders=${k.totalOrders} achievement=$${k.achievement} monthTarget=$${k.monthTarget} away=$${k.awayFromTarget}`
  );
  console.log(`cms=$${k.cmsSales} other=$${k.otherSales} cross=$${k.crossSales}`);
  console.log(
    `green=$${k.greenSales} repeat=$${k.repeatOrders} delivered=${k.deliveredOrders} wip=${k.wipOrders}`
  );

  // member targets: 25 members from the Total table, queries from the CMS table
  const withTarget = data.members.filter((m) => m.hasTarget);
  console.log(`\nmembers with target: ${withTarget.length} | total listed: ${data.members.length}`);
  const keramot = data.members.find((m) => /keramot/i.test(m.name));
  if (keramot) {
    console.log(
      `Keramot: target=${keramot.target} achievement=${keramot.achievement} queries=${keramot.queries} converted=${keramot.converted} cms=${keramot.cmsSales} other=${keramot.otherSales}`
    );
  }
  const withQueries = withTarget.filter((m) => m.queries > 0);
  console.log(`members with queries>0: ${withQueries.length}`);
  const targetSum = withTarget.reduce((s, m) => s + m.target, 0);
  console.log(`sum of member targets: $${targetSum}`);

  // daily series: December dates only (stale November block dropped)
  const months = new Set(data.daily.map((d) => monthKeyOfDate(d.date)));
  console.log(`\ndaily points: ${data.daily.length} | months in series: ${[...months].join(", ")}`);
  console.log("daily sample:", JSON.stringify(data.daily.slice(0, 3)));

  // assertions
  const errs: string[] = [];
  if (data.monthLabel !== "December 2026") errs.push(`monthLabel expected "December 2026", got "${data.monthLabel}"`);
  if (data.monthKey !== "2026-12") errs.push(`monthKey expected 2026-12, got ${data.monthKey}`);
  if (k.totalOrders !== 40) errs.push(`orders expected 40, got ${k.totalOrders}`);
  if (k.achievement !== 14967.6) errs.push(`achievement expected 14967.6, got ${k.achievement}`);
  if (k.cmsSales !== 1785.6) errs.push(`cms expected 1785.6, got ${k.cmsSales}`);
  if (k.otherSales !== 13182) errs.push(`other expected 13182, got ${k.otherSales}`);
  if (k.crossSales !== 0) errs.push(`cross expected 0, got ${k.crossSales}`);
  if (withTarget.length !== 25) errs.push(`targets expected 25, got ${withTarget.length}`);
  if (months.has("2026-11")) errs.push("daily series still contains stale November dates");
  if (keramot && (keramot.target !== 6000 || keramot.queries !== 6 || keramot.converted !== 3))
    errs.push(`Keramot target/queries/converted wrong: ${keramot.target}/${keramot.queries}/${keramot.converted}`);

  if (errs.length) {
    console.error("\nFAILED:\n" + errs.map((e) => "  - " + e).join("\n"));
    process.exit(1);
  }
  console.log("\nALL CHECKS PASSED");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("test crashed:", e);
    process.exit(1);
  });
