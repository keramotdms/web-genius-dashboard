/**
 * Admin-managed member targets (Members tab manage panel).
 *
 * GET    — list every stored target override (admin only).
 * POST   — { items: [{ name, target }], monthKey? } — upsert one or many
 *          targets at once (the bulk-paste path sends the whole list).
 *          A stored value overrides the sheet's target for that member and
 *          appears on the dashboard within seconds (fresh read per request).
 * DELETE — ?nameKey=<normalized name> — clear an override; the member falls
 *          back to the sheet's target (if any).
 */
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { clearMemberTarget, listMemberTargets, setMemberTargets } from "@/lib/member-targets";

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
    const targets = await listMemberTargets();
    return NextResponse.json({ ok: true, targets });
  } catch (e) {
    console.error("GET /api/admin/targets failed:", e);
    return NextResponse.json({ ok: false, error: "Could not load the targets." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const items = Array.isArray(body?.items) ? body.items : [];
    if (items.length === 0) {
      return NextResponse.json({ ok: false, error: "Give at least one target (name + amount)." }, { status: 400 });
    }
    const saved = await setMemberTargets(items, String(body?.monthKey ?? ""));
    return NextResponse.json({ ok: true, saved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Could not save the targets.";
    console.error("POST /api/admin/targets failed:", e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const nameKey = req.nextUrl.searchParams.get("nameKey")?.trim();
    if (!nameKey) {
      return NextResponse.json({ ok: false, error: "nameKey is required." }, { status: 400 });
    }
    const deleted = await clearMemberTarget(nameKey);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: "No stored target for that member." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/admin/targets failed:", e);
    return NextResponse.json({ ok: false, error: "Could not clear the target." }, { status: 500 });
  }
}
