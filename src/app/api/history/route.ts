/**
 * Monthly history — the dashboard's own stored months (MonthlySnapshot).
 *
 * GET            → every stored month, newest first (summary, no raw rows).
 * GET ?month=…   → one month's per-member detail: total sales, CMS vs Others
 *                  split, cross-sell, target and gap — recomputed from the
 *                  stored raw rows at read time.
 */
import { NextRequest, NextResponse } from "next/server";
import { getMonthDetail, listMonthSummaries } from "@/lib/monthly-store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const month = req.nextUrl.searchParams.get("month")?.trim();
    if (month) {
      const detail = await getMonthDetail(month);
      if (!detail) {
        return NextResponse.json({ ok: false, error: "No stored data for that month." }, { status: 404 });
      }
      return NextResponse.json({ ok: true, month: detail });
    }
    const months = await listMonthSummaries();
    return NextResponse.json({ ok: true, months });
  } catch (e) {
    console.error("GET /api/history failed:", e);
    return NextResponse.json({ ok: false, error: "Could not load the monthly history." }, { status: 500 });
  }
}
