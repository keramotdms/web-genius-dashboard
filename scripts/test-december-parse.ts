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
  // CMS-only slices — the Overview counts CMS orders only
  console.log(
    `CMS-only: orders=${k.cmsOrders} delivered=${k.cmsDelivered} wip=${k.cmsWip} green=$${k.cmsGreen} yellow=$${k.cmsYellow} query=$${k.cmsQueryRevenue}(${k.cmsQueryOrders}) brief=$${k.cmsBriefRevenue}(${k.cmsBriefOrders})`
  );
  console.log("byService (CMS):", JSON.stringify(k.byService));
  console.log("bySource (CMS):", JSON.stringify(k.bySource));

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

  // assertions — the month target is the CMS target (the CMS table's Total
  // row). Exact totals drift as the manager adds rows, so assert the
  // invariants (plus the current CMS-target sum) instead of fixed sums.
  const errs: string[] = [];
  if (data.monthLabel !== "December 2026") errs.push(`monthLabel expected "December 2026", got "${data.monthLabel}"`);
  if (data.monthKey !== "2026-12") errs.push(`monthKey expected 2026-12, got ${data.monthKey}`);
  if (k.totalOrders <= 0) errs.push(`orders expected > 0, got ${k.totalOrders}`);
  // headline comparison runs on CMS sales against the CMS target
  if (k.monthTarget !== 56500) errs.push(`monthTarget expected the CMS table Total row 56500, got ${k.monthTarget}`);
  if (k.achievement !== k.cmsSales) errs.push(`achievement (${k.achievement}) must equal cmsSales (${k.cmsSales})`);
  if (k.totalSales !== Math.round((k.cmsSales + k.otherSales) * 10) / 10)
    errs.push(`totalSales (${k.totalSales}) must equal cms+other (${k.cmsSales + k.otherSales})`);
  if (k.awayFromTarget !== Math.round((k.monthTarget - k.cmsSales) * 10) / 10)
    errs.push(`away (${k.awayFromTarget}) must equal target−cms (${k.monthTarget - k.cmsSales})`);
  const expectedPct = k.monthTarget ? Math.round((k.cmsSales / k.monthTarget) * 1000) / 10 : 0;
  if (k.achievementPct !== expectedPct) errs.push(`pct expected ${expectedPct}, got ${k.achievementPct}`);
  if (Math.round(cmsSum * 10) / 10 !== k.cmsSales) errs.push(`daily cms sum (${cmsSum}) must equal cmsSales (${k.cmsSales})`);
  if (withTarget.length !== 25) errs.push(`targets expected 25 (CMS table minus none), got ${withTarget.length}`);
  if (months.has("2026-11")) errs.push("daily series still contains stale November dates");
  // CMS-only slice invariants — the Overview's cards
  if (k.cmsOrders <= 0 || k.cmsOrders > k.totalOrders) errs.push(`cmsOrders (${k.cmsOrders}) must be 1..${k.totalOrders}`);
  if (k.cmsDelivered + k.cmsWip > k.cmsOrders) errs.push("cms delivered+wip cannot exceed cmsOrders");
  if (Math.round((k.cmsGreen + k.cmsYellow) * 10) / 10 > Math.round((k.cmsSales + 0.05) * 10) / 10)
    errs.push(`cms green+yellow (${k.cmsGreen + k.cmsYellow}) cannot exceed cmsSales (${k.cmsSales})`);
  const svcSum = Math.round(Object.values(k.byService).reduce((s, v) => s + v, 0) * 10) / 10;
  if (svcSum !== k.cmsSales) errs.push(`byService sum (${svcSum}) must equal cmsSales (${k.cmsSales})`);
  const srcSum = Math.round(Object.values(k.bySource).reduce((s, v) => s + v, 0) * 10) / 10;
  if (srcSum !== k.cmsSales) errs.push(`bySource sum (${srcSum}) must equal cmsSales (${k.cmsSales})`);
  if (Object.keys(k.byService).some((p) => !/wordpress|wix|shopify|squarespace|webflow/i.test(p)))
    errs.push(`byService must hold CMS platforms only, got ${Object.keys(k.byService).join(", ")}`);
  if (k.cmsQueryRevenue > k.cmsSales + 0.05) errs.push("cms query revenue cannot exceed cmsSales");
  // queries/converted come from the SAA query sheet (December log: 14 queries
  // / 3 sold) — the sales workbook's 242/53 cumulative counts are no longer used
  if (data.funnel.queries !== 14 || data.funnel.converted !== 3)
    errs.push(`funnel queries/converted expected 14/3 (SAA query sheet CMS December tab), got ${data.funnel.queries}/${data.funnel.converted}`);
  if (keramot && (keramot.target !== 6000 || keramot.queries !== 0 || keramot.converted !== 0))
    errs.push(`Keramot target/queries/converted wrong: ${keramot.target}/${keramot.queries}/${keramot.converted} (target 6000; no December queries logged for him)`);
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
