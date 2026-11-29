import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { getAdminOverview } from "@/lib/admin-content";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Aggregate read for the Admin CMS: what lives in the database on top of the
 * Google Sheet — dashboard-added rows, manual site fixes (overrides),
 * tombstoned sheet items and team messages — plus the full lists the System
 * panel needs (override revert, tombstone restore).
 */
export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  try {
    const overview = await getAdminOverview();
    return NextResponse.json({ ok: true, ...overview });
  } catch (e) {
    console.error("GET /api/admin/cms-overview failed:", e);
    return NextResponse.json({ ok: false, error: "Could not load the CMS overview." }, { status: 500 });
  }
}
