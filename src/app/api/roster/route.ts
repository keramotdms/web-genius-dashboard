/**
 * GET /api/roster — Station-Wise Shift Roster data.
 *
 * The roster lives ENTIRELY in the database (RosterStation → RosterMember +
 * RosterProfile); the roster sheet is not consulted at read time. On the
 * first read the tables are seeded once (live sheet best-effort → bundled
 * snapshot fallback, guarded by a RosterMeta marker) — see
 * src/lib/roster-data.ts, shared with the shift-assignment and manage APIs
 * so rule validation sees exactly the same data the UI renders.
 *
 * PROFILE PRIVACY: profile names & CMS are only included for a valid admin
 * session (wg_admin_session cookie, DB-backed). Everyone else gets stations
 * and members without any profile data — stripped server-side, so it never
 * even reaches a non-admin's browser.
 */
import { NextResponse } from "next/server";
import { applyProfilePrivacy, type RosterApiResponse } from "@/lib/roster";
import { getComputedRoster } from "@/lib/roster-data";
import { isAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse<RosterApiResponse & { profilesVisible: boolean }>> {
  const admin = await isAdmin();
  try {
    const { stations, stats, source } = await getComputedRoster();

    // privacy rule: no admin session → no profile names leave the server
    const { stations: safeStations, profilesVisible } = applyProfilePrivacy(stations, admin);
    return NextResponse.json(
      {
        ok: true,
        syncedAt: source.syncedAt,
        source: "database",
        stale: false,
        isAdmin: admin,
        profilesVisible,
        stations: safeStations,
        stats,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    console.error("GET /api/roster failed:", e);
    return NextResponse.json(
      {
        ok: false,
        syncedAt: new Date().toISOString(),
        source: "database",
        stale: true,
        error: "Roster database theke load kora jayni — ektu pore abar try korun.",
        isAdmin: admin,
        stations: [],
        stats: { totalStations: 0, totalMembers: 0, morning: 0, evening: 0, night: 0 },
        profilesVisible: admin,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
