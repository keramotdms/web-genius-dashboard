/**
 * Regenerate src/lib/roster-snapshot.json from a captured grid payload.
 * Usage: bun scripts/gen-roster-snapshot.ts scripts/roster-grid.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { buildRoster, type GridPayload } from "../src/lib/roster";

const [, , input] = process.argv;
if (!input) {
  console.error("usage: bun scripts/gen-roster-snapshot.ts <captured-grid.json>");
  process.exit(1);
}

const grid = JSON.parse(readFileSync(input, "utf8")) as GridPayload;
const { stations, stats } = buildRoster(grid);

const out = {
  capturedAt: new Date().toISOString(),
  note: "Fallback copy of the roster sheet grid — used when the live published-sheet fetch fails.",
  grid,
};

writeFileSync("src/lib/roster-snapshot.json", JSON.stringify(out, null, 1) + "\n");
console.log(`snapshot written: ${stations.length} stations, ${stats.totalMembers} members`);
for (const st of stations) {
  console.log(
    `  [${st.group}] ${st.stationName}: ${st.memberCount} members, ${st.profiles.length} profiles, valid=${st.isRuleValid}`
  );
}
