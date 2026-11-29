import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import {
  createInstructionItem,
  deleteInstructionItem,
  isSheetInstructionId,
  updateInstructionItem,
} from "@/lib/admin-content";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function guard() {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  return null;
}

/** add an item to an instruction sheet (creates the sheet on first item) */
export async function POST(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const section = String(body?.section ?? "").trim().slice(0, 120);
    const title = String(body?.title ?? "").trim().slice(0, 200);
    const link = String(body?.link ?? "").trim().slice(0, 600);
    const note = String(body?.note ?? "").trim().slice(0, 300);
    if (!section || !title) {
      return NextResponse.json(
        { ok: false, error: "Sheet name and document title are required." },
        { status: 400 }
      );
    }
    if (link && !/^https?:\/\//i.test(link)) {
      return NextResponse.json(
        { ok: false, error: "Link must start with http:// or https:// (or leave it empty)." },
        { status: 400 }
      );
    }
    const item = await createInstructionItem(section, title, link, note);
    return NextResponse.json({ ok: true, item });
  } catch (e) {
    console.error("POST /api/admin/instruction-items failed:", e);
    return NextResponse.json({ ok: false, error: "Could not save the item." }, { status: 500 });
  }
}

/** delete one item: dashboard-added rows are removed, sheet items tombstoned */
export async function DELETE(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const id = req.nextUrl.searchParams.get("id")?.trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Item id is required." }, { status: 400 });
    }
    const kind = await deleteInstructionItem(id);
    if (!kind) {
      return NextResponse.json({ ok: false, error: "Item not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, kind });
  } catch (e) {
    console.error("DELETE /api/admin/instruction-items failed:", e);
    return NextResponse.json({ ok: false, error: "Could not delete the item." }, { status: 500 });
  }
}

/**
 * edit a dashboard-added item — title, link, note and even the sheet it lives
 * in (renaming the section moves the item). Sheet-synced items are immutable.
 */
export async function PATCH(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const id = String(body?.id ?? "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Item id is required." }, { status: 400 });
    }
    if (isSheetInstructionId(id)) {
      return NextResponse.json(
        { ok: false, error: "Sheet-synced items can't be edited — delete it and add your own version." },
        { status: 400 }
      );
    }

    const patch: { section?: string; title?: string; link?: string; note?: string } = {};
    if (body?.section !== undefined) {
      const section = String(body.section).trim().slice(0, 120);
      if (!section) {
        return NextResponse.json({ ok: false, error: "Sheet name cannot be empty." }, { status: 400 });
      }
      patch.section = section;
    }
    if (body?.title !== undefined) {
      const title = String(body.title).trim().slice(0, 200);
      if (!title) {
        return NextResponse.json({ ok: false, error: "Document title cannot be empty." }, { status: 400 });
      }
      patch.title = title;
    }
    if (body?.link !== undefined) {
      const link = String(body.link).trim().slice(0, 600);
      if (link && !/^https?:\/\//i.test(link)) {
        return NextResponse.json(
          { ok: false, error: "Link must start with http:// or https:// (or leave it empty)." },
          { status: 400 }
        );
      }
      patch.link = link;
    }
    if (body?.note !== undefined) {
      patch.note = String(body.note).trim().slice(0, 300);
    }
    if (!Object.keys(patch).length) {
      return NextResponse.json({ ok: false, error: "Nothing to update." }, { status: 400 });
    }

    const item = await updateInstructionItem(id, patch);
    if (!item) {
      return NextResponse.json({ ok: false, error: "Item not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, item });
  } catch (e) {
    console.error("PATCH /api/admin/instruction-items failed:", e);
    return NextResponse.json({ ok: false, error: "Could not update the item." }, { status: 500 });
  }
}
