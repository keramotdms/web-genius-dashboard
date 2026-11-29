import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { restoreHiddenItem } from "@/lib/admin-content";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Un-tombstone a hidden sheet item (quote or instruction) so it comes back on
 * the next sheet re-sync — the Admin CMS "System" panel's undo for accidental
 * deletes. The key is the exact HiddenSheetItem key from the overview list.
 */
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const key = String(body?.key ?? "").trim();
    if (!key) {
      return NextResponse.json({ ok: false, error: "Hidden item key is required." }, { status: 400 });
    }
    const restored = await restoreHiddenItem(key);
    return NextResponse.json({ ok: true, restored });
  } catch (e) {
    console.error("POST /api/admin/restore failed:", e);
    return NextResponse.json({ ok: false, error: "Could not restore the item." }, { status: 500 });
  }
}
