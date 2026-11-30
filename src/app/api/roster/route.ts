/**
 * GET /api/roster — Station-Wise Shift Roster data.
 *
 * The team roster lives on a Google Sheet published to the web. Google's
 * published page embeds the grid as base64-encoded JSON inside the HTML;
 * we fetch it server-side (every 5 minutes at most), extract the payload
 * and hand the UI ready-to-render stations.
 *
 * PROFILE PRIVACY: profile names & CMS are only included for a valid admin
 * session (wg_admin_session cookie, DB-backed). Everyone else gets stations
 * and members without any profile data — stripped server-side, so it never
 * even reaches a non-admin's browser.
 *
 * Resilience chain (never fails empty):
 *   1. live published sheet
 *   2. last good payload cached in this server instance
 *   3. bundled snapshot (src/lib/roster-snapshot.json)
 * A degraded answer is flagged with source + stale so the UI can show a
 * "sync failed — showing last copy" badge instead of an error wall.
 */
import { NextResponse } from "next/server";
import {
  ALL_SHIFTS,
  applyProfilePrivacy,
  buildRoster,
  type GridPayload,
  type RosterApiResponse,
  type RosterShift,
  type ShiftOverride,
} from "@/lib/roster";
import { isAdmin } from "@/lib/admin-auth";
import { db, ensureSchema } from "@/lib/db";
import snapshotFile from "@/lib/roster-snapshot.json";

export const revalidate = 300;

const PUB_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vQNrV-Gmrp3yCV8PPtI13BLY0P3748ce_dGz_BI0LEWZPYIXGdBFs73-FYI2HiuaoGLxjDlU7jBj0wb/pubhtml?gid=1791838047&single=true";

/** last good grid on this server instance (survives between requests) */
const lastGood: { grid: GridPayload | null; syncedAt: string } = (globalThis as { __rosterCache?: { grid: GridPayload | null; syncedAt: string } }).__rosterCache ?? {
  grid: null,
  syncedAt: "",
};
(globalThis as { __rosterCache?: { grid: GridPayload | null; syncedAt: string } }).__rosterCache = lastGood;

/** The published HTML embeds the grid JSON base64-encoded inside quotes. */
function extractGrid(html: string): GridPayload | null {
  const blobRe = /"([A-Za-z0-9+/=]{500,})"/g;
  let m: RegExpExecArray | null;
  while ((m = blobRe.exec(html)) !== null) {
    try {
      const decoded = Buffer.from(m[1], "base64").toString("utf8");
      if (!decoded.includes('"index_"')) continue;
      const parsed = JSON.parse(decoded) as GridPayload;
      if (
        Array.isArray(parsed) &&
        Array.isArray(parsed[0]?.data) &&
        parsed[0].data.length > 0
      ) {
        return parsed;
      }
    } catch {
      /* blob is not the grid payload — keep scanning */
    }
  }
  return null;
}

async function fetchLiveGrid(): Promise<GridPayload | null> {
  try {
    const res = await fetch(PUB_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; WebGeniusDashboard/1.0)" },
    });
    if (!res.ok) return null;
    const html = await res.text();
    return extractGrid(html);
  } catch {
    return null;
  }
}

/**
 * Admin-assigned shifts (RosterShiftOverride) applied on top of every fresh
 * sheet sync. A DB hiccup must never take the roster down — worst case the
 * shifts fall back to the sheet pins / auto-assign.
 */
async function loadShiftOverrides(): Promise<ShiftOverride[]> {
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

function respond(
  grid: GridPayload,
  source: RosterApiResponse["source"],
  syncedAt: string,
  admin: boolean,
  overrides: ShiftOverride[],
  error?: string
): NextResponse<RosterApiResponse & { profilesVisible: boolean }> {
  const { stations, stats } = buildRoster(grid, overrides);
  // privacy rule: no admin session → no profile names leave the server
  const { stations: safeStations, profilesVisible } = applyProfilePrivacy(stations, admin);
  return NextResponse.json(
    {
      ok: true,
      syncedAt,
      source,
      stale: source !== "sheet",
      error,
      isAdmin: admin,
      profilesVisible,
      stations: safeStations,
      stats,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(): Promise<NextResponse<RosterApiResponse & { profilesVisible: boolean }>> {
  const admin = await isAdmin();
  const overrides = await loadShiftOverrides();
  const grid = await fetchLiveGrid();
  if (grid) {
    const syncedAt = new Date().toISOString();
    lastGood.grid = grid;
    lastGood.syncedAt = syncedAt;
    return respond(grid, "sheet", syncedAt, admin, overrides);
  }
  if (lastGood.grid) {
    return respond(lastGood.grid, "memory", lastGood.syncedAt, admin, overrides, "Live fetch failed — showing the last synced copy.");
  }
  const snapGrid = (snapshotFile as { grid?: GridPayload; capturedAt?: string }).grid;
  if (snapGrid) {
    return respond(snapGrid, "snapshot", snapshotFile.capturedAt ?? "", admin, overrides, "Live fetch failed — showing a bundled snapshot of the roster.");
  }
  return NextResponse.json(
    {
      ok: false,
      syncedAt: new Date().toISOString(),
      source: "snapshot",
      stale: true,
      error: "Roster sheet is unreachable and no cached copy exists.",
      isAdmin: admin,
      stations: [],
      stats: { totalStations: 0, totalMembers: 0, morning: 0, evening: 0, night: 0 },
      profilesVisible: admin,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
