/**
 * POST /api/roster/shift   — admin assigns a roster member's shift from the
 *                            dashboard: { stationKey, memberName, shift }
 * DELETE /api/roster/shift — removes the override (revert to the sheet pin
 *                            / auto-assign): ?stationKey=…&memberName=…
 *
 * Admin-only (wg_admin_session cookie, DB-backed session). Overrides live in
 * the RosterShiftOverride table and are applied by GET /api/roster on top of
 * every fresh sheet sync, so the sheet stays the source of truth for members
 * & profiles while the shift line can be managed right here.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, ensureSchema } from "@/lib/db";
import { isAdmin } from "@/lib/admin-auth";
import { ALL_SHIFTS, type RosterShift } from "@/lib/roster";

export const dynamic = "force-dynamic";

function clean(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

async function guard(): Promise<NextResponse | null> {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  return null;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const denied = await guard();
  if (denied) return denied;
  try {
    const body = (await req.json().catch(() => ({}))) as {
      stationKey?: unknown;
      memberName?: unknown;
      shift?: unknown;
    };
    const stationKey = clean(body.stationKey, 200);
    const memberName = clean(body.memberName, 120);
    const shift = clean(body.shift, 20) as RosterShift;
    if (!stationKey || !memberName) {
      return NextResponse.json(
        { ok: false, error: "stationKey and memberName are required." },
        { status: 400 }
      );
    }
    if (!ALL_SHIFTS.includes(shift)) {
      return NextResponse.json(
        { ok: false, error: `shift must be one of ${ALL_SHIFTS.join(", ")}.` },
        { status: 400 }
      );
    }
    await ensureSchema();
    const override = await db.rosterShiftOverride.upsert({
      where: { stationKey_memberName: { stationKey, memberName } },
      create: { stationKey, memberName, shift },
      update: { shift },
    });
    return NextResponse.json({ ok: true, override });
  } catch (e) {
    console.error("POST /api/roster/shift failed:", e);
    return NextResponse.json({ ok: false, error: "Could not assign the shift." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const denied = await guard();
  if (denied) return denied;
  try {
    const stationKey = clean(req.nextUrl.searchParams.get("stationKey"), 200);
    const memberName = clean(req.nextUrl.searchParams.get("memberName"), 120);
    if (!stationKey || !memberName) {
      return NextResponse.json(
        { ok: false, error: "stationKey and memberName are required." },
        { status: 400 }
      );
    }
    await ensureSchema();
    await db.rosterShiftOverride.deleteMany({ where: { stationKey, memberName } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/roster/shift failed:", e);
    return NextResponse.json({ ok: false, error: "Could not revert the shift." }, { status: 500 });
  }
}
