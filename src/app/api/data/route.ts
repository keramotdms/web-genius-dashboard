import { NextRequest, NextResponse } from "next/server";
import { loadDashboardData } from "@/lib/orders-store";
import { getMergedReferences } from "@/lib/reference-sites";
import { getMergedInstructions, getMergedQuotes } from "@/lib/admin-content";
import { isAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const force = req.nextUrl.searchParams.get("refresh") === "1";
  try {
    // orders live in the app database (seeded from the sheet on first run);
    // targets, quotations, references and instructions still come from the sheet
    const data = await loadDashboardData(force);
    // merge manually-added sites into the sheet-synced library and apply the
    // manual category-override layer — getMergedReferences never mutates the
    // cached object, it always builds a fresh array.
    // Admin-managed quotations and instruction sheets merge the same way:
    // dashboard-added rows are appended, deleted sheet items stay tombstoned.
    // isAdmin rides the same parallel batch — no extra serial round trip.
    const [references, quotes, instructions, adminFlag] = await Promise.all([
      getMergedReferences(data.references),
      getMergedQuotes(data.quotes),
      getMergedInstructions(data.instructions),
      isAdmin(),
    ]);
    const merged = {
      ...data,
      references,
      quotes,
      instructions,
      // server-computed admin state — drives the manage-members controls on
      // the Individual Performance section (roster does the same via /api/roster)
      isAdmin: adminFlag,
    };
    return NextResponse.json({
      ok: true,
      syncedAt: merged.fetchedAt,
      source: merged.source,
      data: merged,
    });
  } catch (e) {
    console.error("GET /api/data failed:", e);
    return NextResponse.json({ ok: false, error: "Failed to load sheet data" }, { status: 500 });
  }
}
