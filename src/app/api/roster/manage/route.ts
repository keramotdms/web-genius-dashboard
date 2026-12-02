/**
 * POST /api/roster/manage — admin edits the roster itself (the roster sheet
 * is gone; the dashboard database is the single source of truth).
 *
 * Body: { action, ...payload }
 *   add-station     { group, stationName }
 *   delete-station  { stationId }              — cascades members/profiles + shift overrides
 *   add-member      { stationId, name }        — Rule 1 enforced: max 3 per station
 *   remove-member   { memberId }               — also drops the member's shift override
 *   rename-member   { memberId, name }         — keeps the shift override attached
 *   add-profile     { stationId, profile, tag?, cms? }
 *   update-profile  { profileId, profile, tag?, cms? }
 *   remove-profile  { profileId }
 *
 * Admin-only (wg_admin_session cookie, DB-backed session). The read model
 * (GET /api/roster, POST /api/roster/shift validation) recomputes rules from
 * the same tables, so every change lands immediately for everyone.
 */
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import {
  RosterManageError,
  addRosterStation,
  addStationMember,
  addStationProfile,
  deleteRosterStation,
  invalidateRosterCache,
  removeStationMember,
  removeStationProfile,
  renameStationMember,
  updateStationProfile,
} from "@/lib/roster-data";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? "");

    switch (action) {
      case "add-station":
        await addRosterStation(body.group, body.stationName);
        break;
      case "delete-station":
        if (!body.stationId) throw new RosterManageError("stationId dorkar.");
        await deleteRosterStation(String(body.stationId));
        break;
      case "add-member":
        if (!body.stationId) throw new RosterManageError("stationId dorkar.");
        await addStationMember(String(body.stationId), body.name);
        break;
      case "remove-member":
        if (!body.memberId) throw new RosterManageError("memberId dorkar.");
        await removeStationMember(String(body.memberId));
        break;
      case "rename-member":
        if (!body.memberId) throw new RosterManageError("memberId dorkar.");
        await renameStationMember(String(body.memberId), body.name);
        break;
      case "add-profile":
        if (!body.stationId) throw new RosterManageError("stationId dorkar.");
        await addStationProfile(String(body.stationId), body.profile, body.tag, body.cms);
        break;
      case "update-profile":
        if (!body.profileId) throw new RosterManageError("profileId dorkar.");
        await updateStationProfile(String(body.profileId), body.profile, body.tag, body.cms);
        break;
      case "remove-profile":
        if (!body.profileId) throw new RosterManageError("profileId dorkar.");
        await removeStationProfile(String(body.profileId));
        break;
      default:
        return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
    }

    // the read model is cached — drop it so the next GET rebuilds with this
    // change included
    invalidateRosterCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof RosterManageError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    }
    console.error("POST /api/roster/manage failed:", e);
    return NextResponse.json(
      { ok: false, error: "Roster update kora jayni — abar try korun." },
      { status: 500 }
    );
  }
}
