/**
 * Roster engine tests — run against the REAL grid captured from the
 * published sheet (scripts/roster-grid.json) so the assertions cover the
 * exact production payload, not a toy fixture.
 *
 *   bun scripts/test-roster.ts
 */
import { readFileSync } from "node:fs";
import {
  buildRoster,
  computeRoster,
  isFemaleName,
  parseMemberEntry,
  parseProfileEntry,
  parseStations,
  type GridPayload,
} from "../src/lib/roster";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : ` — got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
}

/* ---------- entry parsers ---------- */

const pm = parseMemberEntry("Md. Keramot Ali (Night)");
check("member: keeps persisted shift", pm.persistedShift, "Night");
check("member: strips shift from name", pm.name, "Md. Keramot Ali");

const pm2 = parseMemberEntry("Jubeyar");
check("member: plain name has no shift", pm2.persistedShift, null);

const pm3 = parseMemberEntry("Tashiba (evening)");
check("member: lower-case shift normalises", pm3.persistedShift, "Evening");

const pp = parseProfileEntry("zerobyte_ [RDP]");
check("profile: extracts tag", pp.tag, "RDP");
check("profile: extracts name", pp.profile, "zerobyte_");

const pp2 = parseProfileEntry("pagetech0");
check("profile: no-tag passthrough", pp2.tag, "");

check("female: kaniz", isFemaleName("Kaniz Fatema"), true);
check("female: srabonti diba", isFemaleName("Srabonti Ghosh Diba"), true);
check("female: sharna", isFemaleName("Sharna Cathrina Dias"), true);
check("female: male name not flagged", isFemaleName("Md. Keramot Ali"), false);
check("female: hmf not flagged", isFemaleName("HMF Nihal Thahmid"), false);

/* ---------- real grid ---------- */

const grid = JSON.parse(readFileSync("scripts/roster-grid.json", "utf8")) as GridPayload;
const parsed = parseStations(grid);
const roster = computeRoster(parsed);
const { stats } = buildRoster(grid);

check("stations parsed", parsed.length, 10);
check("elite stations", parsed.filter((s) => s.group === "Elite Station").length, 4);
check("next-up stations", parsed.filter((s) => s.group === "Next-Up Station").length, 6);

const eliteS1 = parsed.find((s) => s.stationName === "Station - 1" && s.group === "Elite Station")!;
check("elite S1 members", eliteS1.members.length, 3);
check("elite S1 persisted shift kept", eliteS1.members[0].persistedShift, "Night");
check("elite S1 profiles", eliteS1.profiles.length, 6);
check("elite S1 profile RDP tag", eliteS1.profiles.find((p) => p.profile === "zerobyte_")?.tag, "RDP");
check("elite S1 profile CMS", eliteS1.profiles[0].cms, "Wix, Wordpress");
check("elite S1 profile block stops at header", parsed.filter((s) => s.group === "Elite Station").length, 4);

const nextS6 = parsed.find((s) => s.stationName === "Station - 6" && s.group === "Next-Up Station")!;
check("next-up S6 single member", nextS6.members.length, 1);
check("next-up S6 persisted Evening", nextS6.members[0].persistedShift, "Evening");
check("next-up S6 profiles", nextS6.profiles.length, 9);

const nextS1 = roster.find((s) => s.stationName === "Station - 1" && s.group === "Next-Up Station")!;
check("roster S1 female detection", nextS1.assignedMembers[0].isFemale, true);
check("roster S1 female auto-shift", nextS1.assignedMembers[0].shift, "Morning");
check("roster S1 male auto-shift", nextS1.assignedMembers[1].shift, "Evening");

const eliteS2 = roster.find((s) => s.stationName === "Station - 2" && s.group === "Elite Station")!;
check(
  "roster: persisted shifts untouched (all 3)",
  eliteS2.assignedMembers.map((m) => m.shift).join(","),
  "Evening,Night,Morning"
);

const eliteS4 = roster.find((s) => s.stationName === "Station - 4" && s.group === "Elite Station")!;
check("roster: female fills first open female slot", eliteS4.assignedMembers.find((m) => m.name === "Kaniz fatema")!.shift, "Morning");

check("rule: 9 valid stations", roster.filter((s) => s.isRuleValid).length, 9);
check("rule: S6 invalid", roster.find((s) => s.group === "Next-Up Station" && s.stationName === "Station - 6")!.isRuleValid, false);
check(
  "rule: S6 missing shifts",
  roster.find((s) => s.group === "Next-Up Station" && s.stationName === "Station - 6")!.missingShifts.join(","),
  "Morning,Night"
);

check("stats: total stations", stats.totalStations, 10);
check("stats: total members", stats.totalMembers, 28);
check("stats: morning", stats.morning, 9);
check("stats: evening", stats.evening, 10);
check("stats: night", stats.night, 9);

/* ---------- garbage safety ---------- */

check("empty grid safe", parseStations(null).length, 0);
check("bad shape safe", parseStations([] as GridPayload).length, 0);
check("garbage rows safe", parseStations([{ data: [{ index_: 0, row: [null] }] }] as GridPayload).length, 0);

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
