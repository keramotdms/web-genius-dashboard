import { NextRequest, NextResponse } from "next/server";
import { changeAdminPassword, isAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Change the admin password from the Admin CMS "System" panel.
 * Requires a live admin session AND the current password — so an unlocked
 * browser is not enough to lock the owner out, and a thief with only the
 * old password still can't get in.
 */
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const current = String(body?.currentPassword ?? "");
    const next = String(body?.newPassword ?? "");
    if (next.length < 8) {
      return NextResponse.json(
        { ok: false, error: "New password must be at least 8 characters." },
        { status: 400 }
      );
    }
    const result = await changeAdminPassword(current, next);
    if (result === "no-password") {
      return NextResponse.json({ ok: false, error: "No admin password exists yet." }, { status: 400 });
    }
    if (result === "wrong-current") {
      return NextResponse.json({ ok: false, error: "Current password is incorrect." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, changed: true });
  } catch (e) {
    console.error("POST /api/admin/password failed:", e);
    return NextResponse.json({ ok: false, error: "Could not change the password." }, { status: 500 });
  }
}
