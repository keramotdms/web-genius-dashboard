import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { loadDashboardData } from "@/lib/orders-store";
import { getMergedReferences, setSiteCategory } from "@/lib/reference-sites";
import { aiConfigured, geminiText } from "@/lib/gemini";
import { CORE_CATEGORIES, OUT_OF_THE_BOX, SUB_CATEGORY_GROUPS, SUB_CATEGORIES } from "@/lib/site-taxonomy";
import type { RefSite } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/**
 * AI migration to the NEW drill-down taxonomy.
 *
 * Candidates are the websites classifyCoreSub could not resolve (subSource
 * "review" — generic "General Business"/"General Ecommerce" names and odd
 * legacy types). Gemini picks ONE sub-category per site from the exact 58-sub
 * list (grouped under the 8 cores, plus "Out of the Box"). Every answer is
 * mapped back to an EXACT list name by token overlap, then stored through the
 * same layer as manual edits (custom row update or SiteOverride row) so it
 * survives sheet re-syncs.
 */

const BATCH_SIZE = 15;
const MAX_BATCHES_PER_CALL = 4;
/** One absolute deadline anchored at REQUEST start — the sheet sync can eat
 * 10–20s before the AI starts, so batching is measured from the very beginning
 * (same lesson as /api/ai/websites/categorize: 72s deadline ≈ 82s worst case,
 * safely inside Vercel's 90s window). */
const MIN_BATCH_WINDOW_MS = 25_000;

function buildTaxonomyText(): string {
  return CORE_CATEGORIES.map(
    (core) =>
      `${core}:\n${(SUB_CATEGORY_GROUPS.find((g) => g.core === core)?.items ?? [])
        .map((s) => `  - ${s}`)
        .join("\n")}`
  ).join("\n");
}

const SUB_STOPWORDS = new Set(["the", "a", "an", "and", "of", "for"]);

/** map a model's free-text guess back to an EXACT sub name (or Out of the Box)
 * by token overlap; ties prefer the more specific name (fewest words). */
function resolveSub(raw: string): string | undefined {
  const text = String(raw).toLowerCase();
  const exact = SUB_CATEGORIES.find((s) => s.toLowerCase() === text);
  if (exact) return exact;
  if (/out ?of ?the ?box|unlisted|outside|none of/.test(text)) return OUT_OF_THE_BOX;
  const words = text.split(/[^a-z0-9&]+/).filter((w) => w.length > 1 && !SUB_STOPWORDS.has(w));
  if (!words.length) return undefined;
  let best: string | undefined;
  let bestScore = 0;
  let bestLen = Infinity;
  for (const sub of [...SUB_CATEGORIES, OUT_OF_THE_BOX]) {
    const subWords = new Set(
      sub.toLowerCase().split(/[^a-z0-9&]+/).filter((w) => w.length > 1 && !SUB_STOPWORDS.has(w))
    );
    const score = words.filter((w) => subWords.has(w)).length;
    if (score > bestScore || (score > 0 && score === bestScore && subWords.size < bestLen)) {
      best = sub;
      bestScore = score;
      bestLen = subWords.size;
    }
  }
  return bestScore > 0 ? best : undefined;
}

async function migrateBatch(batch: RefSite[], deadlineMs: number): Promise<Map<number, string>> {
  const lines = batch
    .map(
      (r, i) =>
        `${i}|${r.platform}|${(r.category || "").replace(/[\n\r|]+/g, " ").slice(0, 80)}|${r.url.replace(/^https?:\/\//, "").slice(0, 90)}`
    )
    .join("\n");

  const prompt = `You classify business websites for a web-development sales team's reference library.

SUB-CATEGORIES (each belongs to one core category — pick the EXACT name):
${buildTaxonomyText()}
${OUT_OF_THE_BOX}: (only when no sub-category fits at all — directories, job boards, forums, NGOs, anything else unlisted)

WEBSITES (index|CMS platform|original category text|url):
${lines}

For EVERY website pick the ONE sub-category whose exact name best matches what the business actually sells or does. Judge by the category text and the URL. Never invent names — answer with a name from the list, character for character if possible.
Return ONLY a compact JSON array (no markdown fences): [{"i": <index>, "sub": "<exact sub-category name>"}]`;

  const raw = (
    await geminiText(
      "You return only valid compact JSON. No commentary.",
      prompt,
      { temperature: 0.1, maxOutputTokens: 4000, timeoutMs: 32_000, deadlineMs },
    )
  )
    .replace(/```json|```/g, "")
    .trim();

  const out = new Map<number, string>();
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start < 0 || end <= start) return out;
  const parsed = JSON.parse(raw.slice(start, end + 1)) as Array<{ i: number; sub?: string }>;
  for (const p of parsed) {
    const idx = Number(p?.i);
    const sub = resolveSub(String(p?.sub ?? ""));
    if (Number.isInteger(idx) && idx >= 0 && idx < batch.length && sub) {
      out.set(idx, sub);
    }
  }
  return out;
}

export async function POST() {
  if (!(await isAdmin())) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  const startedAt = Date.now();
  const deadline = startedAt + 72_000;
  try {
    if (!aiConfigured()) {
      return NextResponse.json(
        { ok: false, error: "AI is not configured — add OPENROUTER_API_KEY or GEMINI_API_KEY in your environment variables first." },
        { status: 400 },
      );
    }

    const data = await loadDashboardData();
    const refs = await getMergedReferences(data.references);
    const all = refs.filter((r) => r.subSource === "review");
    if (!all.length) {
      return NextResponse.json({ ok: true, migrated: 0, remaining: 0, applied: [] });
    }

    const applied: Array<{ url: string; subCategory: string }> = [];
    let processed = 0;
    let warning = "";

    for (let b = 0; b < MAX_BATCHES_PER_CALL && processed < all.length; b++) {
      if (deadline - Date.now() < MIN_BATCH_WINDOW_MS) break;
      const batch = all.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
      if (!batch.length) break;
      try {
        const results = await migrateBatch(batch, deadline);
        processed += batch.length;
        for (const [idx, sub] of results) {
          const site = batch[idx];
          await setSiteCategory(site.url, { businessCategory: sub });
          applied.push({ url: site.url, subCategory: sub });
        }
      } catch (e) {
        console.error("AI migrate-core batch failed:", e);
        warning = e instanceof Error ? e.message : "AI request failed";
        break;
      }
    }

    if (!warning && processed > 0 && applied.length === 0) {
      warning =
        "AI responded but returned no usable sub-category names (a weak free model probably answered). Click again — a stronger model in the chain usually picks up next.";
    }

    return NextResponse.json({
      ok: true,
      migrated: applied.length,
      remaining: Math.max(0, all.length - processed),
      scanned: processed,
      warning,
      applied: applied.slice(0, 12),
    });
  } catch (e) {
    console.error("POST /api/ai/websites/migrate-core failed:", e);
    return NextResponse.json({ ok: false, error: "AI migration failed. Please try again." }, { status: 502 });
  }
}
