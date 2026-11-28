import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { deleteInstructionSection } from "@/lib/admin-content";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** delete a whole instruction sheet (all of its items) */
export async function DELETE(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  try {
    const section = req.nextUrl.searchParams.get("section")?.trim();
    if (!section) {
      return NextResponse.json({ ok: false, error: "Sheet name is required." }, { status: 400 });
    }
    const kind = await deleteInstructionSection(section);
    if (!kind) {
      return NextResponse.json({ ok: false, error: "Sheet not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, kind });
  } catch (e) {
    console.error("DELETE /api/admin/instruction-sections failed:", e);
    return NextResponse.json({ ok: false, error: "Could not delete the sheet." }, { status: 500 });
  }
}
