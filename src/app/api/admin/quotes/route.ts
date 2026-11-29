import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { createQuoteTemplate, deleteQuote, isSheetQuoteId, updateQuoteTemplate } from "@/lib/admin-content";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function guard() {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  return null;
}

/** add a quotation template from the dashboard */
export async function POST(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const title = String(body?.title ?? "").trim().slice(0, 160);
    const text = String(body?.body ?? "").trim().slice(0, 8000);
    if (!title || !text) {
      return NextResponse.json(
        { ok: false, error: "Template title and body are required." },
        { status: 400 }
      );
    }
    const quote = await createQuoteTemplate(title, text);
    return NextResponse.json({ ok: true, quote });
  } catch (e) {
    console.error("POST /api/admin/quotes failed:", e);
    return NextResponse.json({ ok: false, error: "Could not save the template." }, { status: 500 });
  }
}

/**
 * delete a template: dashboard-added rows are removed; sheet-synced templates
 * are tombstoned so the next sheet re-sync never brings them back.
 */
export async function DELETE(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const id = req.nextUrl.searchParams.get("id")?.trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Template id is required." }, { status: 400 });
    }
    const kind = await deleteQuote(id);
    if (!kind) {
      return NextResponse.json({ ok: false, error: "Template not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, kind });
  } catch (e) {
    console.error("DELETE /api/admin/quotes failed:", e);
    return NextResponse.json({ ok: false, error: "Could not delete the template." }, { status: 500 });
  }
}

/**
 * edit a dashboard-added template. Sheet-synced templates are immutable —
 * their source of truth is the Google Sheet — so PATCH answers with a clear
 * hint instead of a silent no-op.
 */
export async function PATCH(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const id = String(body?.id ?? "").trim();
    const title = String(body?.title ?? "").trim().slice(0, 160);
    const text = String(body?.body ?? "").trim().slice(0, 8000);
    if (!id || !title || !text) {
      return NextResponse.json(
        { ok: false, error: "Template id, title and body are required." },
        { status: 400 }
      );
    }
    if (isSheetQuoteId(id)) {
      return NextResponse.json(
        { ok: false, error: "Sheet-synced templates can't be edited — delete it and add your own version." },
        { status: 400 }
      );
    }
    const quote = await updateQuoteTemplate(id, title, text);
    if (!quote) {
      return NextResponse.json({ ok: false, error: "Template not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, quote });
  } catch (e) {
    console.error("PATCH /api/admin/quotes failed:", e);
    return NextResponse.json({ ok: false, error: "Could not update the template." }, { status: 500 });
  }
}
