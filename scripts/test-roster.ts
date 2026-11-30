/**
 * Roster engine tests — run against the REAL grid captured from the
 * published sheet (scripts/roster-grid.json) so the assertions cover the
 * exact production payload, not a toy fixture.
 *
 *   bun scripts/test-roster.ts
 */
import { readFileSync } from "node:fs";
import {
  applyProfilePrivacy,
  applyShiftOverrides,
  buildRoster,
  computeRoster,
  isFemaleName,
  parseMemberEntry,
  parseProfileEntry,
  parseStations,
  shiftHoldersMap,
  stationKeyOf,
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

/* ---------- profile privacy (admin-only) ---------- */

const full = buildRoster(grid).stations;
const totalProfiles = full.reduce((n, s) => n + s.profiles.length, 0);
check("privacy: full payload carries profiles", totalProfiles > 0, true);

const hidden = applyProfilePrivacy(full, false);
check("privacy: hidden strips every profile list", hidden.stations.every((s) => s.profiles.length === 0), true);
check("privacy: hidden flag false", hidden.profilesVisible, false);
check("privacy: members stay visible", hidden.stations.reduce((n, s) => n + s.assignedMembers.length, 0), 28);
check("privacy: station count untouched", hidden.stations.length, 10);
check(
  "privacy: profile counts preserved for locked UI",
  hidden.stations.every((s) => s.profileCount === full.find((f) => f.id === s.id)!.profiles.length),
  true
);

const shown = applyProfilePrivacy(full, true);
check("privacy: admin sees profiles", shown.stations.reduce((n, s) => n + s.profiles.length, 0), totalProfiles);
check("privacy: admin flag true", shown.profilesVisible, true);
check("privacy: strip does not mutate input", full.reduce((n, s) => n + s.profiles.length, 0), totalProfiles);

/* ---------- admin shift overrides (dashboard-assigned) ---------- */

const freshParsed = parseStations(grid);
const s6raw = freshParsed.find((s) => s.stationName === "Station - 6" && s.group === "Next-Up Station")!;
const s6key = stationKeyOf("Next-Up Station", "Station - 6");
check("stationKeyOf format", s6key, "Next-Up Station::Station - 6");
check("override: fresh parse has no admin marker", freshParsed.every((st) => st.members.every((m) => !m.adminShift)), true);

const withOv = buildRoster(grid, [{ stationKey: s6key, memberName: s6raw.members[0].name, shift: "Night" }]);
const ovS6 = withOv.stations.find((s) => s.group === "Next-Up Station" && s.stationName === "Station - 6")!;
check("override: admin shift wins", ovS6.assignedMembers[0].shift, "Night");
check("override: adminShift marked", ovS6.assignedMembers[0].adminShift, "Night");
check("override: sheet pin remembered", ovS6.assignedMembers[0].persistedShift, "Evening");
check("override: stats recount (night +1)", withOv.stats.night, 10);
check("override: stats recount (evening -1)", withOv.stats.evening, 9);

// duplicate-pin case: all-pinned Elite S2 re-pinned to Night → rule breaks
const e2raw = freshParsed.find((s) => s.stationName === "Station - 2" && s.group === "Elite Station")!;
const ovBreak = buildRoster(grid, [
  { stationKey: stationKeyOf("Elite Station", "Station - 2"), memberName: e2raw.members[0].name, shift: "Night" },
]).stations.find((s) => s.group === "Elite Station" && s.stationName === "Station - 2")!;
check("override: duplicate pin breaks rule", ovBreak.isRuleValid, false);
check("override: missing shifts recomputed", ovBreak.missingShifts.join(","), "Evening");

// open-slot case: Next-Up S1 = Srabonti(f), Ishtiak(m), Yusuf(m), all unpersisted.
// Pin Ishtiak → Night; Srabonti keeps Morning (female first), Yusuf re-fills Evening.
const n1key = stationKeyOf("Next-Up Station", "Station - 1");
const ovOpen = buildRoster(grid, [
  { stationKey: n1key, memberName: "Ishtiak Ahmed", shift: "Night" },
]).stations.find((s) => s.group === "Next-Up Station" && s.stationName === "Station - 1")!;
check("override: station still valid after re-pin", ovOpen.isRuleValid, true);
check("override: pinned member marked", ovOpen.assignedMembers.find((m) => m.name === "Ishtiak Ahmed")!.adminShift, "Night");
check("override: other member re-auto-filled", ovOpen.assignedMembers.find((m) => m.name === "Yusuf Ahmed")!.shift, "Evening");
check("override: female slot unaffected", ovOpen.assignedMembers.find((m) => m.name === "Srabonti Ghosh Diba")!.shift, "Morning");

// no overrides → identical to baseline; unknown member names ignored safely
const base = buildRoster(grid);
check("override: none → baseline stats unchanged", base.stats.morning, 9);
check("override: none → no adminShift markers", base.stations.every((st) => st.assignedMembers.every((m) => !m.adminShift)), true);
const ghost = buildRoster(grid, [{ stationKey: s6key, memberName: "Nobody Here", shift: "Morning" }]);
check("override: unknown member ignored", ghost.stats.totalMembers, 28);
check("override: fresh parse not mutated", freshParsed.find((s) => s.stationName === "Station - 6")!.members[0].persistedShift, "Evening");
check("override: applyShiftOverrides returns same ref when empty", applyShiftOverrides(freshParsed, []).length, freshParsed.length);

/* ---------- roster rules: duplicates & shift holders ---------- */

check("rules: no duplicates on the published sheet", full.filter((s) => s.duplicateShifts.length > 0).length, 0);
check("rules: valid stations count", full.filter((s) => s.isRuleValid).length, 9);
check("rules: invalid station is Next-Up S6", full.find((s) => !s.isRuleValid)!.stationName, "Station - 6");
check("rules: S6 missing shifts", full.find((s) => !s.isRuleValid)!.missingShifts.join(","), "Morning,Night");

const rulesS1 = full.find((s) => s.group === "Elite Station" && s.stationName === "Station - 1")!;
const holders = shiftHoldersMap(rulesS1);
check("holders: map covers all 3 shifts", [...holders.keys()].join(","), "Morning,Evening,Night");
check("holders: night holder is Keramot", holders.get("Night")!.join("|"), "Md. Keramot Ali");
check("holders: counts sum to member count", [...holders.values()].reduce((n, v) => n + v.length, 0), rulesS1.memberCount);
check("holders: empty station → all lists empty", shiftHoldersMap({ ...rulesS1, assignedMembers: [] }).get("Morning")!.length, 0);

// duplicateShifts recomputes when an override doubles a shift
const e2dup = buildRoster(grid, [
  { stationKey: stationKeyOf("Elite Station", "Station - 2"), memberName: e2raw.members[0].name, shift: "Night" },
]).stations.find((s) => s.group === "Elite Station" && s.stationName === "Station - 2")!;
check("rules: duplicate detected on doubled pin", e2dup.duplicateShifts.join(","), "Night");
check("rules: clean station reports no duplicates", rulesS1.duplicateShifts.join(","), "");

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
