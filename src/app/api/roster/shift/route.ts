/**
 * POST /api/roster/shift   — admin assigns a roster member's shift from the
 *                            dashboard: { stationKey, memberName, shift, swap? }
 * DELETE /api/roster/shift — removes the override (revert to the pinned
 *                            shift / auto-assign): ?stationKey=…&memberName=…
 *
 * Admin-only (wg_admin_session cookie, DB-backed session). Overrides live in
 * the RosterShiftOverride table and are applied by GET /api/roster on top of
 * every read. The roster itself (members, profiles, stations) lives in the
 * RosterStation/RosterMember/RosterProfile tables and is edited through
 * POST /api/roster/manage.
 *
 * ROSTER RULES (server-enforced):
 *   R1 — every station has exactly 3 members  (Rule enforced by
 *        /api/roster/manage; the UI still surfaces any legacy break)
 *   R2 — the 3 members cover 3 DIFFERENT shifts: a plain POST that would put
 *        two members of the same station on the same shift is rejected 409.
 *        With `swap: true` (or implicitly, when the target shift is held by
 *        exactly one other member) the assignment becomes a duty exchange:
 *        the holder moves to the requester's current shift, atomically, so a
 *        valid station stays valid. The dashboard can never manufacture a
 *        duplicate shift, and it can never turn a clean station dirty.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, ensureSchema } from "@/lib/db";
import { isAdmin } from "@/lib/admin-auth";
import { ALL_SHIFTS, type RosterShift, shiftHoldersMap } from "@/lib/roster";
import { getComputedRoster, invalidateRosterCache } from "@/lib/roster-data";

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

/** total duplicate-shift instances ("Morning ×2" + "Night ×3" → 3). */
function duplicateInstances(pairs: { name: string; shift: RosterShift }[]): number {
  const counts = new Map<RosterShift, number>();
  for (const p of pairs) counts.set(p.shift, (counts.get(p.shift) ?? 0) + 1);
  let dup = 0;
  for (const n of counts.values()) if (n > 1) dup += n - 1;
  return dup;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const denied = await guard();
  if (denied) return denied;
  try {
    const body = (await req.json().catch(() => ({}))) as {
      stationKey?: unknown;
      memberName?: unknown;
      shift?: unknown;
      swap?: unknown;
    };
    const stationKey = clean(body.stationKey, 200);
    const memberName = clean(body.memberName, 120);
    const shift = clean(body.shift, 20) as RosterShift;
    const swapRequested = body.swap === true;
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

    // R2 — validate against the live roster (database + existing overrides),
    // the same pipeline the UI renders, before writing anything. Read FRESH
    // (cache bypass) so a swap can never be simulated against stale shifts.
    const { stations } = await getComputedRoster({ fresh: true });
    const station = stations.find((st) => `${st.group}::${st.stationName}` === stationKey);
    if (!station) {
      return NextResponse.json(
        { ok: false, error: "Station ta database-e pawa jayni — refresh kore abar try korun." },
        { status: 404 }
      );
    }
    const member = station.assignedMembers.find((m) => m.name === memberName);
    if (!member) {
      return NextResponse.json(
        { ok: false, error: `${memberName} ke ei station-e pawa jayni — name bodleche kina dekhun.` },
        { status: 404 }
      );
    }
    if (member.shift === shift) {
      return NextResponse.json(
        { ok: false, error: `${memberName} already on the ${shift} shift.` },
        { status: 400 }
      );
    }

    const holders = (shiftHoldersMap(station).get(shift) ?? []).filter((n) => n !== memberName);

    if (holders.length === 0) {
      // free shift — plain assignment, no duplicate possible
      await ensureSchema();
      const override = await db.rosterShiftOverride.upsert({
        where: { stationKey_memberName: { stationKey, memberName } },
        create: { stationKey, memberName, shift },
        update: { shift },
      });
      invalidateRosterCache();
      return NextResponse.json({ ok: true, override, swap: null });
    }

    if (holders.length > 1) {
      // station already runs a duplicate shift (legacy pin data) — a single
      // target is ambiguous; the roster must be fixed first (remove/pin a
      // member via the manage controls)
      return NextResponse.json(
        {
          ok: false,
          error: `${shift} shift-e ekhon ${holders.length} jon ache (${holders.join(", ")}) — age duplicate ta thik korun.`,
          ruleConflict: { shift, holder: holders[0] },
        },
        { status: 409 }
      );
    }

    const other = holders[0];
    const otherMember = station.assignedMembers.find((m) => m.name === other);
    const memberOldShift = member.shift;
    if (!otherMember) {
      return NextResponse.json(
        { ok: false, error: "Shift holder ta roster-e pawa jayni — refresh kore abar try korun." },
        { status: 409 }
      );
    }
    if (!swapRequested) {
      // target occupied and no swap intent — reject so a silent click can
      // never overwrite someone else's duty
      return NextResponse.json(
        {
          ok: false,
          swapAvailable: true,
          error: `${other} already has the ${shift} shift — swap korle tar duty ${memberOldShift}-e chole jabe (Roster Rule 2).`,
          ruleConflict: { shift, holder: other },
        },
        { status: 409 }
      );
    }

    // swap safety: simulate both moves — duplicate count must not increase
    const simulated = station.assignedMembers.map((m) => {
      if (m.name === memberName) return { name: m.name, shift };
      if (m.name === other) return { name: m.name, shift: memberOldShift };
      return { name: m.name, shift: m.shift };
    });
    if (duplicateInstances(simulated) > duplicateInstances(station.assignedMembers)) {
      return NextResponse.json(
        {
          ok: false,
          error: `Ei swap-e ekta shift duplicate hobe — ${other} er ${memberOldShift} shift arkeu ache. Age oi shift khali korun.`,
          ruleConflict: { shift, holder: other },
        },
        { status: 409 }
      );
    }

    await ensureSchema();
    const [override, swappedOverride] = await db.$transaction([
      db.rosterShiftOverride.upsert({
        where: { stationKey_memberName: { stationKey, memberName } },
        create: { stationKey, memberName, shift },
        update: { shift },
      }),
      db.rosterShiftOverride.upsert({
        where: { stationKey_memberName: { stationKey, memberName: other } },
        create: { stationKey, memberName: other, shift: memberOldShift },
        update: { shift: memberOldShift },
      }),
    ]);
    invalidateRosterCache();
    return NextResponse.json({
      ok: true,
      override,
      swappedOverride,
      swap: { member: other, from: shift, to: memberOldShift },
    });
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
    invalidateRosterCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/roster/shift failed:", e);
    return NextResponse.json({ ok: false, error: "Could not revert the shift." }, { status: 500 });
  }
}
