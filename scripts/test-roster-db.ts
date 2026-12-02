/**
 * Roster DATABASE integration tests — runs the real pipeline
 * (ensureSchema → ensureRosterSeeded → getComputedRoster → manage ops)
 * against the local webgenius Postgres (.env DATABASE_URL).
 *
 * The live-sheet fetch is stubbed out so the seed uses the bundled
 * snapshot deterministically; the production seed will prefer the live
 * sheet and fall back to this exact same snapshot path.
 *
 *   bun scripts/test-roster-db.ts
 */
import { db, ensureSchema } from "../src/lib/db";
import {
  RosterManageError,
  addRosterStation,
  addStationMember,
  addStationProfile,
  deleteRosterStation,
  ensureRosterSeeded,
  getComputedRoster,
  removeStationMember,
  removeStationProfile,
  renameStationMember,
  updateStationProfile,
} from "../src/lib/roster-data";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : ` — got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`
  );
}

// deterministic seed: force the snapshot fallback path
globalThis.fetch = (async () => {
  throw new Error("test-offline");
}) as typeof fetch;

/* ---------- reset + seed ---------- */

await ensureSchema();
await db.rosterProfile.deleteMany();
await db.rosterMember.deleteMany();
await db.rosterStation.deleteMany();
await db.rosterMeta.deleteMany({ where: { key: "roster:seeded" } });

await ensureRosterSeeded();
const first = await getComputedRoster();
check("seed: source database", first.source.source, "database");
check("seed: syncedAt set", first.source.syncedAt.length > 0, true);
check("seed: 10 stations", first.stations.length, 10);
check("seed: 28 members", first.stats.totalMembers, 28);
check("seed: shift split 9/10/9", `${first.stats.morning}/${first.stats.evening}/${first.stats.night}`, "9/10/9");
check("seed: 63 profiles", first.stations.reduce((n, s) => n + s.profiles.length, 0), 63);
check("seed: marker present", (await db.rosterMeta.findUnique({ where: { key: "roster:seeded" } })) !== null, true);

/* ---------- sheet pins became DB shifts ---------- */

const eliteS1 = first.stations.find((s) => s.group === "Elite Station" && s.stationName === "Station - 1")!;
const keramot = eliteS1.assignedMembers.find((m) => m.name === "Md. Keramot Ali")!;
check("pin: Keramot shift Night", keramot.shift, "Night");
check("pin: Keramot persistedShift Night", keramot.persistedShift, "Night");
const jubeyar = eliteS1.assignedMembers.find((m) => m.name === "Jubeyar")!;
check("pin: Jubeyar auto-assigned (no pin)", jubeyar.persistedShift, null);
check("ids: every member has DB id", first.stations.every((s) => s.assignedMembers.every((m) => !!m.id)), true);
check("ids: every profile has DB id", first.stations.every((s) => s.profiles.every((p) => !!p.id)), true);

/* ---------- admin override still works on DB data ---------- */

const nextS1 = first.stations.find((s) => s.group === "Next-Up Station" && s.stationName === "Station - 1")!;
check("override-free: female auto Morning", nextS1.assignedMembers[0].shift, "Morning");

/* ---------- manage: members (Rule 1 + duplicate guard) ---------- */

const s6 = first.stations.find((s) => s.group === "Next-Up Station" && s.stationName === "Station - 6")!;
check("S6 starts with 1 member", s6.memberCount, 1);

const added = await addStationMember(s6.id, "Test Member One");
check("add member", added.name, "Test Member One");

let dupErr = "";
try {
  await addStationMember(s6.id, "test member one");
} catch (e) {
  dupErr = e instanceof RosterManageError ? e.message : "";
}
check("duplicate member blocked", dupErr.includes("already"), true);

await addStationMember(s6.id, "Test Member Two");

let ruleErr = "";
try {
  await addStationMember(s6.id, "Test Member Three");
} catch (e) {
  ruleErr = e instanceof RosterManageError ? e.message : "";
}
check("4th member blocked (Rule 1)", ruleErr.includes("Rule 1"), true);

/* ---------- manage: rename carries the shift override ---------- */

const s6Key = "Next-Up Station::Station - 6";
await db.rosterShiftOverride.upsert({
  where: { stationKey_memberName: { stationKey: s6Key, memberName: "Test Member One" } },
  create: { stationKey: s6Key, memberName: "Test Member One", shift: "Night" },
  update: { shift: "Night" },
});
await renameStationMember(added.id, "Test Member Renamed");
const ovAfter = await db.rosterShiftOverride.findFirst({
  where: { stationKey: s6Key, memberName: "Test Member Renamed" },
});
check("override follows rename", ovAfter?.shift ?? null, "Night");

/* ---------- manage: remove member drops the override ---------- */

await removeStationMember(added.id);
const ovGone = await db.rosterShiftOverride.findFirst({
  where: { stationKey: s6Key, memberName: "Test Member Renamed" },
});
check("override removed with member", ovGone ?? null, null);

/* ---------- manage: profiles ---------- */

const prof = await addStationProfile(s6.id, "test_profile", "RDP", "Wix");
await updateStationProfile(prof.id, "test_profile_2", "", "Shopify");
const afterUpdate = (await getComputedRoster()).stations.find((s) => s.id === s6.id)!;
const updated = afterUpdate.profiles.find((p) => p.id === prof.id);
check("profile updated", `${updated?.profile}/${updated?.tag}/${updated?.cms}`, "test_profile_2//Shopify");
await removeStationProfile(prof.id);
const afterRemove = (await getComputedRoster()).stations.find((s) => s.id === s6.id)!;
check("profile removed", afterRemove.profiles.some((p) => p.id === prof.id), false);

/* ---------- manage: stations ---------- */

const st = await addRosterStation("Next-Up Station", "Station - 99");
check("station created", !!st.id, true);

let dupStErr = "";
try {
  await addRosterStation("Next-Up Station", "Station - 99");
} catch (e) {
  dupStErr = e instanceof RosterManageError ? e.message : "";
}
check("duplicate station blocked", dupStErr.includes("already"), true);

let badGroupErr = "";
try {
  await addRosterStation("Bogus Group", "Station - X");
} catch (e) {
  badGroupErr = e instanceof RosterManageError ? e.message : "";
}
check("unknown group blocked", badGroupErr.includes("Group must be"), true);

await addStationMember(st.id, "Temp Member");
await deleteRosterStation(st.id);
check("station cascade deleted", (await getComputedRoster()).stations.some((s) => s.stationName === "Station - 99"), false);
check("cascade dropped members", await db.rosterMember.count({ where: { name: "Temp Member" } }), 0);

/* ---------- cleanup test members + rule state ---------- */

const s6final = (await getComputedRoster()).stations.find((s) => s.id === s6.id)!;
for (const m of s6final.assignedMembers.filter((m) => m.name.startsWith("Test Member"))) {
  await removeStationMember(m.id);
}
check("S6 back to 1 member", (await getComputedRoster()).stations.find((s) => s.id === s6.id)!.memberCount, 1);

/* ---------- seed idempotence ---------- */

await ensureRosterSeeded();
const last = await getComputedRoster();
check("seed idempotent (no reseed)", last.stations.length, 10);
check("final stats intact", last.stats.totalMembers, 28);

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
