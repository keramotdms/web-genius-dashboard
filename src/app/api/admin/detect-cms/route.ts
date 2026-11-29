import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { probeAll } from "@/lib/cms-detect";
import { aiLabelCmsBatch, extractSignals } from "@/lib/ai-cms";
import { setSiteCategory } from "@/lib/reference-sites";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * CMS detection for "Other"-platform library websites.
 *
 * Two tiers per call:
 *  1. deterministic fingerprinting (headers + meta generator + HTML markers)
 *  2. optional AI labeling (ai: true) for sites that answer but show no
 *     fingerprint — Gemini gets the page signals and answers with one of the
 *     six platforms or "unknown"; only high/medium confidence is persisted.
 *
 * The client chunks the URL list (≤20 per call) and shows progress; every
 * label is saved as a SiteOverride.platform value (survives sheet re-syncs).
 * Unlabeled sites stay "Other" — the library keeps a visible Custom/Other
 * card for them, so nothing ever hides.
 */
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  try {
    const body = (await req.json().catch(() => ({}))) as { urls?: unknown; ai?: boolean };
    const urls = Array.isArray(body.urls)
      ? [...new Set(body.urls.map((u) => String(u).trim()).filter((u) => /^https?:\/\//i.test(u)))].slice(0, 20)
      : [];
    if (!urls.length) {
      return NextResponse.json({ ok: false, error: "No valid URLs received." }, { status: 400 });
    }

    const startedAt = Date.now();
    const left = () => 58_000 - (Date.now() - startedAt); // stay inside the 60s window

    // --- tier 1: fingerprints ---
    const probed = await probeAll(urls, 8, 10_000);

    // second chance for transient timeouts/slow hosts when time allows
    const stubborn = probed.filter((p) => !p.platform && !p.reachable);
    if (stubborn.length && left() > 20_000) {
      const retried = await probeAll(stubborn.map((p) => p.url), 8, 8_000);
      for (const r of retried) {
        const slot = probed.find((p) => p.url === r.url);
        if (slot && (r.platform || r.reachable)) Object.assign(slot, r);
      }
    }

    const detected: Array<{ url: string; platform: string; via: string }> = [];
    const needsAi: typeof probed = [];
    for (const item of probed) {
      const platform = item.platform;
      if (platform) {
        await setSiteCategory(item.url, { platform });
        detected.push({ url: item.url, platform, via: "fingerprint" });
      } else if (body.ai && item.reachable) {
        needsAi.push(item);
      }
    }

    // --- tier 2: AI labeling for reachable-but-unmarked sites. One batch of
    // ≤12 per call — the client loops the remaining "Other" sites on the
    // next click, so nothing is lost, while this request never overruns. ---
    let aiLabeled = 0;
    const batch = needsAi.slice(0, 12);
    if (batch.length && left() > 25_000) {
      const signals = batch
        .filter((item) => item.html.length > 100)
        .map((item) => extractSignals(item.url, item.html));
      if (signals.length) {
        const labels = await aiLabelCmsBatch(signals, Math.min(30_000, Math.max(8_000, left() - 3_000)));
        for (const label of labels) {
          // persist confident answers only; low-confidence guesses stay Other
          if (label.platform !== "unknown" && label.confidence !== "low") {
            await setSiteCategory(label.url, { platform: label.platform });
            detected.push({ url: label.url, platform: label.platform, via: "ai" });
            aiLabeled++;
          }
        }
      }
    }

    const unreachable = probed.filter((p) => !p.reachable && !p.platform).length;
    return NextResponse.json({
      ok: true,
      scanned: probed.length,
      detected: detected.length,
      aiLabeled,
      unreachable,
      undetected: probed.length - detected.length,
      aiRemaining: Math.max(0, needsAi.length - 12),
      results: detected,
    });
  } catch (e) {
    console.error("POST /api/admin/detect-cms failed:", e);
    return NextResponse.json({ ok: false, error: "CMS detection failed. Please try again." }, { status: 502 });
  }
}
