/**
 * Admin-managed member list (Individual Performance section).
 *
 * GET    — list every add/remove change (admin only).
 * POST   — { action: "add" | "remove", name } — add a member by hand or mark
 *          one as laid-off/resigned (admin only).
 * DELETE — ?nameKey=<normalized name> — undo a change: an un-removed member's
 *          sheet data flows straight back; an un-added one disappears (admin
 *          only).
 *
 * Removing a member hides them everywhere AND their orders stop counting
 * toward KPIs; the change survives every sheet re-sync.
 */
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { addMemberChange, deleteMemberChange, listMemberChanges, removeMemberChange } from "@/lib/member-list";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function guard() {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  return null;
}

/** full change list for the manage-members panel */
export async function GET() {
  const denied = await guard();
  if (denied) return denied;
  try {
    const changes = await listMemberChanges();
    return NextResponse.json({ ok: true, changes });
  } catch (e) {
    console.error("GET /api/admin/members failed:", e);
    return NextResponse.json({ ok: false, error: "Could not load the member list changes." }, { status: 500 });
  }
}

/** add a member by hand, or remove a laid-off / resigned one */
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
    const change = action === "add" ? await addMemberChange(name) : await removeMemberChange(name);
    return NextResponse.json({ ok: true, change });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Could not update the member list.";
    console.error("POST /api/admin/members failed:", e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

/** undo an add or a removal — the member's sheet data flows straight back */
export async function DELETE(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const nameKey = req.nextUrl.searchParams.get("nameKey")?.trim();
    if (!nameKey) {
      return NextResponse.json({ ok: false, error: "nameKey is required." }, { status: 400 });
    }
    const deleted = await deleteMemberChange(nameKey);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: "Change not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/admin/members failed:", e);
    return NextResponse.json({ ok: false, error: "Could not undo the change." }, { status: 500 });
  }
}
