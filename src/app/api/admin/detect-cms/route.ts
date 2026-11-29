import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { probeAll } from "@/lib/cms-detect";
import { setSiteCategory } from "@/lib/reference-sites";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * CMS detection for "Other"-platform library websites.
 *
 * The client chunks the URL list (≤20 per call) and shows progress; each call
 * probes every URL with an 8s timeout and bounded concurrency (8), saves every
 * detection as a SiteOverride.platform value (survives sheet re-syncs) and
 * reports back. Undetected sites stay "Other" — the library keeps a visible
 * Custom/Other card for them.
 */
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  try {
    const body = (await req.json().catch(() => ({}))) as { urls?: unknown };
    const urls = Array.isArray(body.urls)
      ? [...new Set(body.urls.map((u) => String(u).trim()).filter((u) => /^https?:\/\//i.test(u)))].slice(0, 20)
      : [];
    if (!urls.length) {
      return NextResponse.json({ ok: false, error: "No valid URLs received." }, { status: 400 });
    }

    const probed = await probeAll(urls, 8, 8_000);
    const detected: Array<{ url: string; platform: string }> = [];
    for (const item of probed) {
      const platform = item.platform;
      if (platform) {
        await setSiteCategory(item.url, { platform });
        detected.push({ url: item.url, platform });
      }
    }

    return NextResponse.json({
      ok: true,
      scanned: probed.length,
      detected: detected.length,
      undetected: probed.length - detected.length,
      results: detected,
    });
  } catch (e) {
    console.error("POST /api/admin/detect-cms failed:", e);
    return NextResponse.json({ ok: false, error: "CMS detection failed. Please try again." }, { status: 502 });
  }
}
