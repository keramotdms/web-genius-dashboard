/**
 * AI tier of CMS labeling (tier 2, after the deterministic fingerprints of
 * cms-detect.ts fail). For sites that ARE reachable but show no recognizable
 * fingerprint, this asks Gemini to identify the builder from the page's
 * signals — title, meta tags, script/link URLs, class names and a text
 * snippet. Free-text "other builder" answers (Framer, Duda, Showit, …) are
 * NOT forced onto our six platforms: those sites honestly stay "Other".
 *
 * Sites are labeled in batches (one Gemini call per ~12 sites, JSON output)
 * and every answer is validated against a strict allow-list before it is
 * persisted, so a chatty model can never write a bogus platform.
 */

import { geminiText } from "@/lib/gemini";

/** the six platforms the drill-down Level 1 shows as named cards */
export const CMS_PLATFORMS = ["WordPress", "Shopify", "Wix", "Squarespace", "Webflow", "GHL"] as const;
export type CmsPlatform = (typeof CMS_PLATFORMS)[number];

const ALLOWED: ReadonlySet<string> = new Set([...CMS_PLATFORMS, "unknown"]);

export interface SiteSignals {
  url: string;
  title: string;
  metaDescription: string;
  generator: string;
  scripts: string[];
  links: string[];
  bodyClass: string;
  text: string;
}

/** Distill a fetched HTML page into compact AI-consumable signals. */
export function extractSignals(url: string, html: string): SiteSignals {
  const pick = (re: RegExp): string => (html.match(re)?.[1] ?? "").trim().slice(0, 300);
  const attrs = (tag: string, attr: string, limit: number): string[] => {
    const re = new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']{4,220})["']`, "gi");
    const out: string[] = [];
    const seen = new Set<string>();
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) && out.length < limit) {
      const v = m[1];
      // only asset-ish attributes carry builder fingerprints
      if (!/\.js|\.css|cdn|static|assets|\/_next|\/assets\/|\/files\//i.test(v)) continue;
      const key = v.slice(0, 80);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(v);
    }
    return out;
  };
  const bodyClass = pick(/<body[^>]*\sclass=["']([^"']{0,200})["']/i).slice(0, 200);
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
  return {
    url,
    title: pick(/<title[^>]*>([^<]{1,200})<\/title>/i),
    metaDescription: pick(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']{0,300})["']/i),
    generator: pick(/<meta[^>]+name=["']generator["'][^>]*content=["']([^"']{0,120})["']/i),
    scripts: attrs("script", "src", 16),
    links: attrs("link", "href", 10),
    bodyClass,
    text,
  };
}

export interface AiCmsLabel {
  url: string;
  platform: string; // one of CMS_PLATFORMS or "unknown"
  builder: string; // free text, diagnostics only (e.g. "Framer")
  confidence: "high" | "medium" | "low";
  reason: string;
}

const SYSTEM = `You are a website-forensics assistant. For each site you get a URL and signals extracted from its homepage HTML (title, meta description, generator tag, script srcs, link hrefs, body class, visible text). Identify which website builder / CMS built the site.

Reply with ONLY a JSON array, one object per input site, same order:
[{"url":"...","builder":"<free text builder name>","platform":"<one of: WordPress, Shopify, Wix, Squarespace, Webflow, GHL, unknown>","confidence":"high|medium|low","reason":"<max 12 words>"}]

Rules:
- platform MUST be one of the listed values. When the builder is anything else (Framer, Duda, Showit, Format, Cargo, Weebly, Odoo, custom React/Next app, …) use "unknown".
- WordPress clues: wp-content, wp-includes, wp-json, WooCommerce, Elementor, theme names in body class.
- Shopify clues: cdn.shopify.com, myshopify, Shopify.theme, Shopify storefront JS, /products/, /collections/ paths with Shopify scripts.
- Wix clues: wixstatic, parastorage, wix-code, site-member patterns.
- Squarespace clues: squarespace domains, sqs- classes, template IDs.
- Webflow clues: website-files.com assets, data-wf-page, w- classes.
- GHL clues: leadconnector, msgsndr, gohighlevel funnel markup — but GHL chat/calendar WIDGETS are embedded on sites built elsewhere; only say GHL when the page itself looks like a GHL funnel/page (no other structural CMS).
- "unknown" + the real builder name in "builder" is ALWAYS better than a wrong platform.`;

/** strip code fences / prose a chatty model may add around the JSON */
function parseJsonArray(raw: string): unknown[] | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const arr = JSON.parse(cleaned.slice(start, end + 1));
    return Array.isArray(arr) ? arr : null;
  } catch {
    return null;
  }
}

/**
 * Label one batch (≤12 sites) with a single Gemini call. Malformed or missing
 * answers come back as confidence "low" + platform "unknown" — callers simply
 * skip those, so a bad batch can never corrupt the library.
 */
export async function aiLabelCmsBatch(items: SiteSignals[], timeoutMs = 40_000): Promise<AiCmsLabel[]> {
  const fallback = (url: string): AiCmsLabel => ({
    url, platform: "unknown", builder: "", confidence: "low",
    reason: "no usable AI answer",
  });
  if (!items.length) return [];
  const user =
    `Sites (${items.length}):\n` +
    items
      .map((s) => {
        const sig = [
          `title: ${s.title}`,
          s.generator ? `generator: ${s.generator}` : "",
          s.metaDescription ? `meta: ${s.metaDescription.slice(0, 160)}` : "",
          s.bodyClass ? `bodyClass: ${s.bodyClass.slice(0, 120)}` : "",
          s.scripts.length ? `scripts: ${s.scripts.slice(0, 10).join(" | ")}` : "",
          s.links.length ? `links: ${s.links.slice(0, 6).join(" | ")}` : "",
          s.text ? `text: ${s.text.slice(0, 500)}` : "",
        ].filter(Boolean).join("\n  ");
        return `- ${s.url}\n  ${sig}`;
      })
      .join("\n\n");
  try {
    const raw = await geminiText(
      SYSTEM,
      user,
      { temperature: 0.1, maxOutputTokens: 2_000, timeoutMs },
    );
    const arr = parseJsonArray(raw);
    if (!arr) return items.map((s) => fallback(s.url));
    const byUrl = new Map<string, Record<string, unknown>>();
    for (const row of arr) {
      const r = row as Record<string, unknown>;
      const u = String(r.url ?? "").trim();
      if (u) byUrl.set(u.replace(/\/+$/, ""), r);
    }
    return items.map((s) => {
      const r = byUrl.get(s.url.replace(/\/+$/, ""));
      if (!r) return fallback(s.url);
      const platform = String(r.platform ?? "unknown").trim();
      const conf = String(r.confidence ?? "low").toLowerCase();
      return {
        url: s.url,
        platform: ALLOWED.has(platform) ? platform : "unknown",
        builder: String(r.builder ?? "").slice(0, 60),
        confidence: conf === "high" || conf === "medium" ? (conf as "high" | "medium") : "low",
        reason: String(r.reason ?? "").slice(0, 120),
      };
    });
  } catch {
    return items.map((s) => fallback(s.url));
  }
}
