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
    `CMS achievement=$${k.achievement} totalSales=$${k.totalSales} monthTarget=$${k.monthTarget} away=$${k.awayFromTarget} pct=${k.achievementPct}%`
  );
  console.log(
    `cms=$${k.cmsSales} other=$${k.otherSales} cross=$${k.crossSales} | dailyAvgCms=$${k.dailyAvgCms} dailyAvgSales=$${k.dailyAvgSales}`
  );
  console.log(
    `green=$${k.greenSales} repeat=$${k.repeatOrders} delivered=${k.deliveredOrders} wip=${k.wipOrders}`
  );

  // member targets: 25 members from the Total table, queries from the CMS table
  const withTarget = data.members.filter((m) => m.hasTarget);
  console.log(`\nmembers with target: ${withTarget.length} | total listed: ${data.members.length}`);
  const keramot = data.members.find((m) => /keramot/i.test(m.name));
  if (keramot) {
    console.log(
      `Keramot: target=${keramot.target} achievement=${keramot.achievement} cms=${keramot.cmsSales} gap=${keramot.gap} queries=${keramot.queries} converted=${keramot.converted}`
    );
  }
  const withQueries = withTarget.filter((m) => m.queries > 0);
  console.log(`members with queries>0: ${withQueries.length}`);
  const targetSum = withTarget.reduce((s, m) => s + m.target, 0);
  console.log(`sum of member targets: $${targetSum}`);

  // daily series: December dates only (stale November block dropped) + CMS line
  const months = new Set(data.daily.map((d) => monthKeyOfDate(d.date)));
  const cmsSum = data.daily.reduce((s, d) => s + d.cms, 0);
  console.log(`\ndaily points: ${data.daily.length} | months in series: ${[...months].join(", ")} | cms sum=$${Math.round(cmsSum * 10) / 10}`);
  console.log("daily sample:", JSON.stringify(data.daily.slice(0, 3)));
  const topCms = data.members[0];
  console.log(`top member (CMS ranking): ${topCms?.name} cms=$${topCms?.cmsSales}`);

  // assertions — the month target is a CMS target. Exact totals drift as the
  // manager adds rows, so assert the invariants instead of fixed sums.
  const errs: string[] = [];
  if (data.monthLabel !== "December 2026") errs.push(`monthLabel expected "December 2026", got "${data.monthLabel}"`);
  if (data.monthKey !== "2026-12") errs.push(`monthKey expected 2026-12, got ${data.monthKey}`);
  if (k.totalOrders <= 0) errs.push(`orders expected > 0, got ${k.totalOrders}`);
  // headline comparison runs on CMS sales
  if (k.achievement !== k.cmsSales) errs.push(`achievement (${k.achievement}) must equal cmsSales (${k.cmsSales})`);
  if (k.totalSales !== Math.round((k.cmsSales + k.otherSales) * 10) / 10)
    errs.push(`totalSales (${k.totalSales}) must equal cms+other (${k.cmsSales + k.otherSales})`);
  if (k.awayFromTarget !== Math.round((k.monthTarget - k.cmsSales) * 10) / 10)
    errs.push(`away (${k.awayFromTarget}) must equal target−cms (${k.monthTarget - k.cmsSales})`);
  const expectedPct = k.monthTarget ? Math.round((k.cmsSales / k.monthTarget) * 1000) / 10 : 0;
  if (k.achievementPct !== expectedPct) errs.push(`pct expected ${expectedPct}, got ${k.achievementPct}`);
  if (Math.round(cmsSum * 10) / 10 !== k.cmsSales) errs.push(`daily cms sum (${cmsSum}) must equal cmsSales (${k.cmsSales})`);
  if (withTarget.length !== 25) errs.push(`targets expected 25, got ${withTarget.length}`);
  if (months.has("2026-11")) errs.push("daily series still contains stale November dates");
  if (keramot && (keramot.target !== 6000 || keramot.queries !== 6 || keramot.converted !== 3))
    errs.push(`Keramot target/queries/converted wrong: ${keramot.target}/${keramot.queries}/${keramot.converted}`);
  if (keramot && keramot.gap !== Math.round((6000 - keramot.cmsSales) * 10) / 10)
    errs.push(`Keramot CMS gap must be target−cms, got ${keramot.gap}`);
  if (topCms && topCms.cmsSales <= 0) errs.push(`top member should be a CMS seller, got ${topCms.name} cms=${topCms.cmsSales}`);
  // ranking: every member must not have a CMS-seller below them
  for (let i = 1; i < Math.min(data.members.length, 10); i++) {
    if (data.members[i].cmsSales > data.members[i - 1].cmsSales)
      errs.push(`member ranking broken at ${i}: ${data.members[i - 1].name} (${data.members[i - 1].cmsSales}) before ${data.members[i].name} (${data.members[i].cmsSales})`);
  }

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
