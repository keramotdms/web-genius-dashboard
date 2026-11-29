import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { clearSiteOverride } from "@/lib/reference-sites";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Revert one website to its sheet-synced classification by removing the
 * manual override row (Admin CMS "Library" reset action). Custom sites have
 * no override layer, so they answer "nothing to revert" instead of 404.
 */
export async function DELETE(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  try {
    const url = req.nextUrl.searchParams.get("url")?.trim().toLowerCase();
    if (!url) {
      return NextResponse.json({ ok: false, error: "Website URL is required." }, { status: 400 });
    }
    const removed = await clearSiteOverride(url);
    return NextResponse.json({ ok: true, removed });
  } catch (e) {
    console.error("DELETE /api/admin/overrides failed:", e);
    return NextResponse.json({ ok: false, error: "Could not revert the website." }, { status: 500 });
  }
}
