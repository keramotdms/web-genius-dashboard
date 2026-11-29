/**
 * Best-effort CMS detection for reference websites whose platform is "Other".
 *
 * 48% of the library sat in "Other" because the sheet never recorded the CMS
 * and the domains are custom (so URL sniffing finds nothing). This module
 * fetches each homepage once and looks for platform fingerprints in the
 * response headers, the meta generator tag and the HTML body.
 *
 * Tier 1 (this module) is deterministic: generator tag first (Wix and most
 * builders literally declare themselves), then precise structural markers.
 * Marker PRECEDENCE matters more than marker presence — chat/scheduling
 * widgets (e.g. GHL's leadconnector/msgsndr snippets) are embedded into sites
 * built on ANY platform, so GHL is checked LAST and only wins when nothing
 * structural matched (a WordPress site with a GHL chat widget is WordPress).
 *
 * Tier 2 (ai-cms.ts) asks Gemini to label sites that are reachable but left
 * unmarked by these fingerprints. Anything undetectable stays "Other" — the
 * UI keeps a visible "Custom / Other" card so no site ever hides.
 */

/** Realistic browser UA — some WAFs 403 unknown bots outright, which would
 * hide perfectly fingerprintable sites behind a blocked response. */
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/**
 * Ordered fingerprints: the first matching platform wins.
 * Structural markers only — deliberately narrow so a marker hit is proof.
 * (loose tokens like "highlevel" alone match ordinary English — "high level
 * coaching" — and "divi" matches "individual"; both caused false labels.)
 */
const MARKERS: Array<{ platform: string; re: RegExp }> = [
  // Shopify: its CDN + global JS object are on every storefront (incl. headless)
  { platform: "Shopify", re: /cdn\.shopify\.com|myshopify\.com|Shopify\.theme|shopify-features|x-shopify/i },
  // WordPress: core asset paths + block editor marks
  { platform: "WordPress", re: /wp-content|wp-includes|\/wp-json|wp-emoji|wp-block-|oembed\/1\.0\/embed/i },
  // Wix: static asset domain + request headers
  { platform: "Wix", re: /wixstatic|parastorage|_partials\/wix|wix-code|x-wix-request-id|wix\.com\/website-builder/i },
  // Squarespace: own CDN + site markup
  { platform: "Squarespace", re: /squarespace\.com|squarespace\.cdn|sqs-block|sqs-site|static1\.squarespace/i },
  // Webflow: asset CDN + generated page attributes
  { platform: "Webflow", re: /assets\.website-files\.com|assets-global\.website-files|webflow\.js|data-wf-page|w-mod-js/i },
  // GHL LAST: leadconnector/msgsndr are widget/CDN domains that appear as
  // embedded chat/calendar/form snippets on sites built with any platform.
  { platform: "GHL", re: /leadconnector|msgsndr|gohighlevel|highlevel\.app/i },
];

/** <meta name="generator" content="..."> — the most authoritative signal when
 * present (Wix, WordPress, Squarespace, Webflow all declare it). */
function generatorPlatform(generator: string): string | null {
  const g = generator.toLowerCase();
  if (/wix/.test(g)) return "Wix";
  if (/wordpress/.test(g)) return "WordPress";
  if (/squarespace/.test(g)) return "Squarespace";
  if (/webflow/.test(g)) return "Webflow";
  if (/shopify/.test(g)) return "Shopify";
  if (/go.?high.?level|leadconnector/.test(g)) return "GHL";
  return null;
}

/** extract the generator meta content, if any */
export function extractGenerator(html: string): string | null {
  const m = html.match(/<meta[^>]+name=["']generator["'][^>]*content=["']([^"']{0,120})["']/i)
    ?? html.match(/<meta[^>]+content=["']([^"']{0,120})["'][^>]*name=["']generator["']/i);
  return m ? m[1].trim() : null;
}

/**
 * Pick the platform from response headers + HTML body. Generator tag first
 * (authoritative), then ordered structural markers, first hit wins.
 */
export function detectFromMarkup(headers: Headers, html: string): string | null {
  const gen = extractGenerator(html);
  const fromGen = gen ? generatorPlatform(gen) : null;
  if (fromGen) return fromGen;

  const headerBlob = ["x-shopify-stage", "x-shopid", "x-wix-request-id", "x-wix-static-link"]
    .map((h) => `${h}:${headers.get(h) ?? ""}`)
    .join(" ")
    .toLowerCase();
  const blob = `${headerBlob}\n${html.slice(0, 400_000)}`;
  for (const { platform, re } of MARKERS) {
    if (re.test(blob)) return platform;
  }
  return null;
}

export interface ProbeResult {
  url: string;
  /** detected platform — null when nothing fingerprinted */
  platform: string | null;
  /** HTTP status of the final response (0 = network error / timeout) */
  status: number;
  /** meta generator content, when present (diagnostics + AI context) */
  generator: string | null;
  /** true when the site answered with an HTML page we could read */
  reachable: boolean;
  /** first 150KB of the HTML — lets the AI tier work WITHOUT refetching */
  html: string;
}

/**
 * Fetch one site and try to fingerprint its CMS. Never throws — failures are
 * reported via status 0 / platform null so the AI tier can decide what to do
 * with them (unreachable sites cannot be labeled honestly and stay "Other").
 */
export async function analyzeSite(url: string, timeoutMs = 10_000): Promise<ProbeResult> {
  const out: ProbeResult = { url, platform: null, status: 0, generator: null, reachable: false, html: "" };
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "en" },
    });
    out.status = res.status;
    if (!res.ok) return out;
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("html")) return out;
    const html = await res.text();
    out.reachable = html.length > 200;
    out.html = html.slice(0, 150_000); // enough for signals, light on memory
    out.generator = extractGenerator(html);
    out.platform = detectFromMarkup(res.headers, html);
    return out;
  } catch {
    return out;
  }
}

/** backwards-compatible probe: platform only */
export async function probeSitePlatform(url: string, timeoutMs = 10_000): Promise<string | null> {
  return (await analyzeSite(url, timeoutMs)).platform;
}

/** run probes with bounded concurrency, preserving order */
export async function probeAll(
  urls: string[],
  concurrency = 8,
  timeoutMs = 10_000,
): Promise<ProbeResult[]> {
  const out: ProbeResult[] = urls.map((url) => ({ url, platform: null, status: 0, generator: null, reachable: false, html: "" }));
  let next = 0;
  async function worker() {
    while (next < out.length) {
      const item = out[next++];
      const res = await analyzeSite(item.url, timeoutMs);
      Object.assign(item, res);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, out.length) }, worker));
  return out;
}
