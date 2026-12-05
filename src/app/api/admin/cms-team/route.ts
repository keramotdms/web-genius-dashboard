/**
 * Admin-managed CMS Sales Team roster (Members tab manage panel).
 *
 * GET    — list the team (admin only).
 * POST   — { action: "add" | "remove", name } — add a member to the CMS Sales
 *          Team or take one off it (admin only). Adding also registers an
 *          "added" member-list row so the name shows in the ALL-members view
 *          as a zero row until orders/targets exist.
 *
 * The team is served fresh on every /api/data request (cmsTeam field), so an
 * add/remove made here shows up on every open dashboard within seconds.
 */
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { normKey } from "@/lib/cms-team";
import { addCmsTeamMember, listCmsTeam, removeCmsTeamMember } from "@/lib/cms-team-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function guard() {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  return null;
}

export async function GET() {
  const denied = await guard();
  if (denied) return denied;
  try {
    const team = await listCmsTeam();
    return NextResponse.json({ ok: true, team });
  } catch (e) {
    console.error("GET /api/admin/cms-team failed:", e);
    return NextResponse.json({ ok: false, error: "Could not load the CMS Sales Team." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action ?? "").trim();
    const name = String(body?.name ?? "").trim().slice(0, 80);
    if (action !== "add" && action !== "remove") {
      return NextResponse.json({ ok: false, error: "action must be \"add\" or \"remove\"." }, { status: 400 });
    }
    if (!name) {
      return NextResponse.json({ ok: false, error: "Member name is required." }, { status: 400 });
    }
    if (action === "add") {
      const member = await addCmsTeamMember(name);
      return NextResponse.json({ ok: true, member });
    }
    const removed = await removeCmsTeamMember(normKey(name));
    if (!removed) {
      return NextResponse.json({ ok: false, error: "That name is not on the CMS Sales Team." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Could not update the CMS Sales Team.";
    console.error("POST /api/admin/cms-team failed:", e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
