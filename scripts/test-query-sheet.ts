/**
 * Verify the SAA query-sheet integration:
 *  1. fetchQueryStats("2026-12") → tab "CMS (December) 2026", 14 queries / 3 sold
 *  2. the full dashboard carries those numbers per member (stale cumulative
 *     counts from the sales workbook are gone)
 */
import { fetchQueryStats } from "../src/lib/query-sheet";
import { getDashboardData } from "../src/lib/sheet-data";

let failures = 0;
function expect(label: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}  → ${String(actual)}${ok ? "" : ` (expected ${String(expected)})`}`);
}

const EXPECTED: Record<string, { queries: number; converted: number }> = {
  "rakib md osman faruque": { queries: 3, converted: 0 },
  "md jahidul hasan": { queries: 2, converted: 1 },
  "md ismail": { queries: 2, converted: 1 },
  "kaniz fatema": { queries: 2, converted: 0 },
  "ishtiak ahmed": { queries: 1, converted: 0 },
  "md anisur rahman": { queries: 1, converted: 0 },
  "shishir chowdhory": { queries: 1, converted: 0 },
  "ashraful alam": { queries: 1, converted: 0 },
  "hmf nihal thahmid": { queries: 1, converted: 1 },
};

async function main() {
  console.log("── fetchQueryStats(2026-12) ──");
  const stats = await fetchQueryStats("2026-12");
  expect("tab", stats.tabName, "CMS (December) 2026");
  expect("teamQueries", stats.teamQueries, 14);
  expect("teamConverted", stats.teamConverted, 3);
  expect("members tracked", stats.members.size, EXPECTED_COUNT);
  for (const [key, exp] of Object.entries(EXPECTED)) {
    const m = stats.members.get(key);
    expect(`${key}.queries`, m?.queries, exp.queries);
    expect(`${key}.converted`, m?.converted, exp.converted);
  }
  expect("byDate 2026-12-01 queries", stats.byDate.get("2026-12-01")?.queries, 13);
  expect("byDate 2026-12-02 queries", stats.byDate.get("2026-12-02")?.queries, 1);

  console.log("\n── full dashboard (getDashboardData) ──");
  const dash = await getDashboardData(true);
  expect("month", dash.monthLabel, "December 2026");
  expect("funnel.queries", dash.funnel.queries, 14);
  expect("funnel.converted", dash.funnel.converted, 3);
  const byName = (name: string) =>
    dash.members.find((m) => m.name.toLowerCase().replace(/[.\-_'"]/g, " ").replace(/\s+/g, " ").trim().includes(name));
  expect("Keramot queries (stale 6 → 0)", byName("keramot")?.queries, 0);
  expect("Jahidul queries", byName("jahidul")?.queries, 2);
  expect("Jahidul converted", byName("jahidul")?.converted, 1);
  expect("Rakib Osman queries", byName("osman faruque")?.queries, 3);
  expect("HMF Nihal present", Boolean(byName("nihal")), true);
  expect("HMF Nihal converted", byName("nihal")?.converted, 1);
  console.log(`\n${failures ? `${failures} FAILURES` : "ALL PASS"}`);
  process.exit(failures ? 1 : 0);
}

const EXPECTED_COUNT = Object.keys(EXPECTED).length;
main().catch((e) => {
  console.error("ERROR:", e);
  process.exit(1);
});
