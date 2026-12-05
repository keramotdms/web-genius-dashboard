/**
 * Shared roster data access — the single source chain used by
 * GET /api/roster (render), POST /api/roster/shift (rule validation) and
 * POST /api/roster/manage (admin CRUD).
 *
 * SOURCE OF TRUTH: the dashboard database (RosterStation → RosterMember +
 * RosterProfile). The roster sheet is gone completely — nothing in this
 * module ever fetches it. A brand-new database is seeded ONCE from the
 * bundled snapshot (src/lib/roster-snapshot.json) and a RosterMeta marker
 * guarantees the seed never runs twice (so admin edits can never be
 * silently overwritten).
 *
 * The old sheet pins ("Name (Night)") became RosterMember.shift; admin-
 * assigned shifts (RosterShiftOverride) are merged on top of every read, so
 * rule checks see exactly what the UI renders.
 *
 * READ PATH SPEED: the computed roster is cached in-process for 30s so tab
 * switches don't wait on the database; every write path calls
 * invalidateRosterCache() and rule validation reads fresh.
 */
import {
  ALL_SHIFTS,
  buildRosterFromParsed,
  parseStations,
  type GridPayload,
  type ParsedStation,
  type RosterShift,
  type ShiftOverride,
} from "@/lib/roster";
import { db, ensureSchema } from "@/lib/db";
import snapshotFile from "@/lib/roster-snapshot.json";

const SEED_KEY = "roster:seeded";

export interface RosterSource {
  source: "database";
  syncedAt: string;
  error?: string;
}

/* ------------------------------------------------------------------ */
/* One-time seed: bundled snapshot (the sheet is never fetched)         */
/* ------------------------------------------------------------------ */

/** Insert parsed stations (grid → parseStations output) into the DB. */
async function writeParsedToDb(parsed: ParsedStation[], seedSource: string): Promise<void> {
  let order = 0;
  for (const st of parsed) {
    const station = await db.rosterStation.create({
      data: {
        group: st.group,
        stationName: st.stationName,
        sortOrder: order,
      },
    });
    order += 1;
    for (let i = 0; i < st.members.length; i++) {
      const m = st.members[i];
      await db.rosterMember.create({
        data: { stationId: station.id, name: m.name, shift: m.persistedShift ?? "", sortOrder: i },
      });
    }
    for (let i = 0; i < st.profiles.length; i++) {
      const p = st.profiles[i];
      await db.rosterProfile.create({
        data: {
          stationId: station.id,
          profile: p.profile,
          tag: p.tag,
          cms: p.cms,
          sortOrder: i,
        },
      });
    }
  }
  await db.rosterMeta.upsert({
    where: { key: SEED_KEY },
    create: {
      key: SEED_KEY,
      value: JSON.stringify({
        at: new Date().toISOString(),
        source: seedSource,
        stations: parsed.length,
        members: parsed.reduce((n, s) => n + s.members.length, 0),
        profiles: parsed.reduce((n, s) => n + s.profiles.length, 0),
      }),
    },
    update: { value: JSON.stringify({ at: new Date().toISOString(), source: seedSource }) },
  });
}

let seedPromise: Promise<void> | null = null;

/** Seed once per process; concurrent callers share the same promise. */
export function ensureRosterSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedRosterOnce().catch((e) => {
      // allow a retry on the next request if the seed failed
      seedPromise = null;
      throw e;
    });
  }
  return seedPromise;
}

async function seedRosterOnce(): Promise<void> {
  await ensureSchema();
  const marker = await db.rosterMeta.findUnique({ where: { key: SEED_KEY } });
  if (marker) return;
  // partial-seed recovery: a previous attempt crashed mid-write (marker
  // missing but stations already exist) — mark it seeded instead of
  // re-running into unique-constraint errors over admin-visible data.
  const existingCount = await db.rosterStation.count();
  if (existingCount > 0) {
    await db.rosterMeta.upsert({
      where: { key: SEED_KEY },
      create: { key: SEED_KEY, value: JSON.stringify({ at: new Date().toISOString(), source: "partial-recovery" }) },
      update: {},
    });
    return;
  }
  // THE SHEET IS GONE — the bundled snapshot is the only seed source, used
  // once for a brand-new database. A database that already carries roster
  // data (marker missing but stations present) is marked seeded without
  // writing anything, so admin-managed rows are never overwritten.
  const parsed = parseStations(
    (snapshotFile as { grid?: GridPayload; capturedAt?: string }).grid ?? null
  );
  const seedSource = "snapshot";
  if (!parsed.length) {
    throw new Error("roster seed failed: bundled snapshot unusable");
  }
  await writeParsedToDb(parsed, seedSource);
  console.log(`roster seeded from ${seedSource}: ${parsed.length} stations`);
}

/* ------------------------------------------------------------------ */
/* Admin-assigned shift overrides (dashboard-assigned)                 */
/* ------------------------------------------------------------------ */

/**
 * Admin-assigned shifts (RosterShiftOverride) applied on top of every read.
 * A DB hiccup must never take the roster down — worst case the shifts fall
 * back to the pinned/auto shifts.
 */
export async function loadShiftOverrides(): Promise<ShiftOverride[]> {
  try {
    await ensureSchema();
    const rows = await db.rosterShiftOverride.findMany({
      select: { stationKey: true, memberName: true, shift: true },
    });
    return rows
      .map((r) => ({
        stationKey: r.stationKey,
        memberName: r.memberName,
        shift: r.shift as RosterShift,
      }))
      .filter((o) => ALL_SHIFTS.includes(o.shift));
  } catch (e) {
    console.error("roster: shift overrides unavailable:", e);
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Read path                                                           */
/* ------------------------------------------------------------------ */

async function loadRosterStations(): Promise<{ parsed: ParsedStation[]; syncedAt: string }> {
  const rows = await db.rosterStation.findMany({
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: {
      members: { orderBy: { sortOrder: "asc" } },
      profiles: { orderBy: { sortOrder: "asc" } },
    },
  });
  let syncedAt = "";
  for (const r of rows) {
    const t = r.updatedAt?.toISOString?.() ?? "";
    if (t > syncedAt) syncedAt = t;
  }
  const parsed: ParsedStation[] = rows.map((r) => ({
    id: r.id,
    group: r.group,
    stationName: r.stationName,
    rowIndex: r.sortOrder,
    lastRowIndex: r.sortOrder,
    members: r.members.map((m) => ({
      id: m.id,
      name: m.name,
      persistedShift: (ALL_SHIFTS as string[]).includes(m.shift) ? (m.shift as RosterShift) : null,
    })),
    profiles: r.profiles.map((p) => ({ id: p.id, profile: p.profile, tag: p.tag, cms: p.cms })),
  }));
  return { parsed, syncedAt };
}

/**
 * The fully computed roster (overrides merged in), straight from the
 * database. Used as the cache-miss path of getComputedRoster.
 */
async function loadComputedRoster(): Promise<{
  stations: ReturnType<typeof buildRosterFromParsed>["stations"];
  stats: ReturnType<typeof buildRosterFromParsed>["stats"];
  overrides: ShiftOverride[];
  source: RosterSource;
}> {
  await ensureRosterSeeded();
  const { parsed, syncedAt } = await loadRosterStations();
  const overrides = await loadShiftOverrides();
  const { stations, stats } = buildRosterFromParsed(parsed, overrides);
  return { stations, stats, overrides, source: { source: "database", syncedAt } };
}

/* ------------------------------------------------------------------ */
/* Read cache — 30s per process + a DB copy for cold serverless boots   */
/* ------------------------------------------------------------------ */

type ComputedRoster = Awaited<ReturnType<typeof loadComputedRoster>>;

const ROSTER_CACHE_TTL_MS = 30_000;
let rosterCache: { data: ComputedRoster; at: number } | null = null;

/* Cold instances (Vercel freezes a lambda after ~a minute idle) used to pay
 * every roster query again. The computed roster is mirrored into RosterMeta
 * and restored with ONE tiny query; every write drops both cache layers via
 * invalidateRosterCache(), and a missed invalidation self-heals after
 * ROSTER_DB_CACHE_MAX_AGE. The copy holds full stations (incl. profiles) but
 * never leaves the server — applyProfilePrivacy still runs per request. */
const ROSTER_DB_CACHE_KEY = "roster-cache:computed";
const ROSTER_DB_CACHE_SCHEMA = 1;
const ROSTER_DB_CACHE_MAX_AGE_MS = 10 * 60 * 1000;

async function readRosterDbCache(): Promise<ComputedRoster | null> {
  try {
    await ensureSchema();
    const rows = await db.$queryRawUnsafe<Array<{ value: string }>>(
      `SELECT "value" FROM "RosterMeta" WHERE "key" = $1`,
      ROSTER_DB_CACHE_KEY,
    );
    const raw = rows?.[0]?.value;
    if (!raw) return null;
    const j = JSON.parse(raw) as { schema?: number; at?: number; data?: ComputedRoster };
    if (j.schema !== ROSTER_DB_CACHE_SCHEMA || !j.at || Date.now() - j.at >= ROSTER_DB_CACHE_MAX_AGE_MS) return null;
    return j.data ?? null;
  } catch {
    return null;
  }
}

async function writeRosterDbCache(data: ComputedRoster): Promise<void> {
  try {
    await ensureSchema();
    const json = JSON.stringify({ schema: ROSTER_DB_CACHE_SCHEMA, at: Date.now(), data });
    await db.$executeRawUnsafe(
      `INSERT INTO "RosterMeta" ("key", "value") VALUES ($1, $2)
       ON CONFLICT ("key") DO UPDATE SET "value" = $2`,
      ROSTER_DB_CACHE_KEY,
      json,
    );
  } catch {
    /* best-effort — the next read reloads from the tables */
  }
}

/** Drop the cached computed roster — called after every roster write. */
export function invalidateRosterCache(): void {
  rosterCache = null;
  // also drop the DB copy so OTHER instances (cold boots) never serve a
  // roster older than this write — best-effort, self-heals after 10 min
  void db
    .$executeRawUnsafe(`DELETE FROM "RosterMeta" WHERE "key" = $1`, ROSTER_DB_CACHE_KEY)
    .catch(() => {});
}

/**
 * The fully computed roster (overrides merged in) from the database.
 *
 * Served from a short in-process cache, then from the DB payload copy, so
 * opening the roster tab never waits on several sequential DB round trips —
 * on a cold serverless instance that used to be multiple seconds.
 * `fresh: true` skips both caches — rule validation (shift assignment) uses
 * it so a duty swap can never be simulated against stale data. Every write
 * path also calls invalidateRosterCache(), so a cache is never older than
 * the last write.
 */
export async function getComputedRoster(opts?: { fresh?: boolean }): Promise<ComputedRoster> {
  if (!opts?.fresh && rosterCache && Date.now() - rosterCache.at < ROSTER_CACHE_TTL_MS) {
    return rosterCache.data;
  }
  if (!opts?.fresh) {
    const cached = await readRosterDbCache();
    if (cached) {
      rosterCache = { data: cached, at: Date.now() };
      return cached;
    }
  }
  const data = await loadComputedRoster();
  rosterCache = { data, at: Date.now() };
  void writeRosterDbCache(data);
  return data;
}

/* ------------------------------------------------------------------ */
/* Admin manage operations (station / member / profile CRUD)           */
/* ------------------------------------------------------------------ */

/** Error with an HTTP status — the manage route maps it to a JSON response. */
export class RosterManageError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const ROSTER_GROUPS = ["Elite Station", "Next-Up Station"] as const;

function clean(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

async function stationKeyOfId(stationId: string): Promise<{ stationKey: string; group: string; stationName: string }> {
  const st = await db.rosterStation.findUnique({ where: { id: stationId } });
  if (!st) throw new RosterManageError("Station ta database-e pawa jayni — refresh kore abar try korun.", 404);
  return { stationKey: `${st.group}::${st.stationName}`, group: st.group, stationName: st.stationName };
}

/** Members of a station — 3-member rule (Rule 1) is enforced here. */
export async function addStationMember(stationId: string, rawName: unknown): Promise<{ id: string; name: string }> {
  const name = clean(rawName, 80);
  if (!name) throw new RosterManageError("Member er naam dorkar.");
  await ensureSchema();
  const st = await db.rosterStation.findUnique({
    where: { id: stationId },
    include: { members: true },
  });
  if (!st) throw new RosterManageError("Station ta database-e pawa jayni — refresh kore abar try korun.", 404);
  if (st.members.length >= 3) {
    throw new RosterManageError(
      `Rule 1 — ek station-e shudhu 3 jon member. Age ekjon remove korun (ekhon ${st.members.length} jon).`,
      409
    );
  }
  const dup = st.members.find((m) => m.name.toLowerCase() === name.toLowerCase());
  if (dup) throw new RosterManageError(`"${name}" already ei station-e ache.`, 409);
  const member = await db.rosterMember.create({
    data: { stationId, name, sortOrder: st.members.length },
  });
  return { id: member.id, name: member.name };
}

/** Removing a member also drops their shift override (if any). */
export async function removeStationMember(memberId: string): Promise<void> {
  await ensureSchema();
  const member = await db.rosterMember.findUnique({ where: { id: memberId } });
  if (!member) throw new RosterManageError("Member ta database-e pawa jayni — refresh kore abar try korun.", 404);
  const { stationKey } = await stationKeyOfId(member.stationId);
  await db.$transaction([
    db.rosterShiftOverride.deleteMany({ where: { stationKey, memberName: member.name } }),
    db.rosterMember.delete({ where: { id: memberId } }),
  ]);
}

/** Renaming a member keeps their shift override attached (name is the key). */
export async function renameStationMember(memberId: string, rawName: unknown): Promise<{ name: string }> {
  const name = clean(rawName, 80);
  if (!name) throw new RosterManageError("Notun naam dorkar.");
  await ensureSchema();
  const member = await db.rosterMember.findUnique({
    where: { id: memberId },
    include: { station: { include: { members: true } } },
  });
  if (!member) throw new RosterManageError("Member ta database-e pawa jayni — refresh kore abar try korun.", 404);
  const dup = member.station.members.find(
    (m) => m.id !== memberId && m.name.toLowerCase() === name.toLowerCase()
  );
  if (dup) throw new RosterManageError(`"${name}" naam ei station-e already ache.`, 409);
  const { stationKey } = await stationKeyOfId(member.stationId);
  await db.$transaction([
    db.rosterMember.update({ where: { id: memberId }, data: { name } }),
    db.rosterShiftOverride.updateMany({
      where: { stationKey, memberName: member.name },
      data: { memberName: name },
    }),
  ]);
  return { name };
}

export async function addStationProfile(
  stationId: string,
  rawProfile: unknown,
  rawTag: unknown,
  rawCms: unknown
): Promise<{ id: string; profile: string }> {
  const profile = clean(rawProfile, 80);
  const tag = clean(rawTag, 40);
  const cms = clean(rawCms, 120);
  if (!profile) throw new RosterManageError("Profile name dorkar.");
  await ensureSchema();
  const st = await db.rosterStation.findUnique({
    where: { id: stationId },
    include: { profiles: { orderBy: { sortOrder: "asc" } } },
  });
  if (!st) throw new RosterManageError("Station ta database-e pawa jayni — refresh kore abar try korun.", 404);
  const created = await db.rosterProfile.create({
    data: { stationId, profile, tag, cms, sortOrder: st.profiles.length },
  });
  return { id: created.id, profile: created.profile };
}

export async function updateStationProfile(
  profileId: string,
  rawProfile: unknown,
  rawTag: unknown,
  rawCms: unknown
): Promise<void> {
  const profile = clean(rawProfile, 80);
  const tag = clean(rawTag, 40);
  const cms = clean(rawCms, 120);
  if (!profile) throw new RosterManageError("Profile name dorkar.");
  await ensureSchema();
  const existing = await db.rosterProfile.findUnique({ where: { id: profileId } });
  if (!existing) throw new RosterManageError("Profile ta database-e pawa jayni — refresh kore abar try korun.", 404);
  await db.rosterProfile.update({ where: { id: profileId }, data: { profile, tag, cms } });
}

export async function removeStationProfile(profileId: string): Promise<void> {
  await ensureSchema();
  const existing = await db.rosterProfile.findUnique({ where: { id: profileId } });
  if (!existing) throw new RosterManageError("Profile ta database-e pawa jayni — refresh kore abar try korun.", 404);
  await db.rosterProfile.delete({ where: { id: profileId } });
}

export async function addRosterStation(rawGroup: unknown, rawName: unknown): Promise<{ id: string }> {
  const group = clean(rawGroup, 40);
  const stationName = clean(rawName, 60);
  if (!ROSTER_GROUPS.includes(group as (typeof ROSTER_GROUPS)[number])) {
    throw new RosterManageError(`Group must be one of: ${ROSTER_GROUPS.join(", ")}.`);
  }
  if (!stationName) throw new RosterManageError("Station naam dorkar (jemon: Station - 9).");
  await ensureSchema();
  const count = await db.rosterStation.count({ where: { group } });
  try {
    const created = await db.rosterStation.create({
      data: { group, stationName, sortOrder: count },
    });
    return { id: created.id };
  } catch (e) {
    // Prisma unique violation (P2002) → the station already exists in this group
    if (typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "P2002") {
      throw new RosterManageError(`"${stationName}" ei group-e already ache.`, 409);
    }
    throw e;
  }
}

/** Deleting a station cascades members/profiles and drops its shift overrides. */
export async function deleteRosterStation(stationId: string): Promise<void> {
  await ensureSchema();
  const { stationKey } = await stationKeyOfId(stationId);
  await db.$transaction([
    db.rosterShiftOverride.deleteMany({ where: { stationKey } }),
    db.rosterStation.delete({ where: { id: stationId } }),
  ]);
}
