/**
 * GET /api/roster — Station-Wise Shift Roster data.
 *
 * The team roster lives on a Google Sheet published to the web. The fetch +
 * fallback chain (live sheet → instance memory → bundled snapshot) lives in
 * src/lib/roster-data.ts, shared with the shift-assignment API so rule
 * validation sees exactly the same data the UI renders.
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
  const { stations, stats, source } = await getComputedRoster();

  if (!source.grid) {
    return NextResponse.json(
      {
        ok: false,
        syncedAt: new Date().toISOString(),
        source: "snapshot",
        stale: true,
        error: source.error,
        isAdmin: admin,
        stations: [],
        stats: { totalStations: 0, totalMembers: 0, morning: 0, evening: 0, night: 0 },
        profilesVisible: admin,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // privacy rule: no admin session → no profile names leave the server
  const { stations: safeStations, profilesVisible } = applyProfilePrivacy(stations, admin);
  return NextResponse.json(
    {
      ok: true,
      syncedAt: source.syncedAt,
      source: source.source,
      stale: source.source !== "sheet",
      error: source.error,
      isAdmin: admin,
      profilesVisible,
      stations: safeStations,
      stats,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
