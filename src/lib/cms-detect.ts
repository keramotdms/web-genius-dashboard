/**
 * Best-effort CMS detection for reference websites whose platform is "Other".
 *
 * 48% of the library sits in "Other" because the sheet never recorded the CMS
 * and the domains are custom (so URL sniffing finds nothing). This module
 * fetches each homepage once and looks for platform fingerprints in the
 * response headers and HTML body. Anything undetectable stays "Other" — the
 * UI keeps a visible "Custom / Other" card so no site ever hides.
 */

const UA =
  "Mozilla/5.0 (compatible; ReferenceLibraryBot/1.0; +https://web-genius-dashboard.vercel.app)";

const MARKERS: Array<{ platform: string; re: RegExp }> = [
  { platform: "Shopify", re: /cdn\.shopify\.com|myshopify\.com|x-shopify/i },
  { platform: "WordPress", re: /wp-content|wp-includes|\/wp-json|wp-emoji/i },
  { platform: "Wix", re: /static\.wixstatic\.com|wixstatic|_partials\/wix|wix-code/i },
  { platform: "Squarespace", re: /squarespace\.com|static1\.squarespace|sqs-block|sqs-site/i },
  { platform: "Webflow", re: /assets\.website-files\.com|webflow\.js|data-wf-page|w-mod-js/i },
  { platform: "GHL", re: /leadconnector|gohighlevel|highlevel|msgsndr|funnelbuilder/i },
];

/** pick the platform from response headers + HTML body (first hit wins, order tuned) */
export function detectFromMarkup(headers: Headers, html: string): string | null {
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

/**
 * Fetch one site and try to fingerprint its CMS. Returns null on any failure
 * (network error, timeout, blocked bot) — the site simply stays "Other".
 */
export async function probeSitePlatform(url: string, timeoutMs = 8_000): Promise<string | null> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": UA, Accept: "text/html,*/*" },
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    const html = ct.includes("html") ? await res.text() : "";
    return detectFromMarkup(res.headers, html);
  } catch {
    return null;
  }
}

/** run probes with bounded concurrency, preserving order */
export async function probeAll(
  urls: string[],
  concurrency = 8,
  timeoutMs = 8_000,
): Promise<Array<{ url: string; platform: string | null }>> {
  const out: Array<{ url: string; platform: string | null }> = urls.map((url) => ({ url, platform: null }));
  let next = 0;
  async function worker() {
    while (next < out.length) {
      const item = out[next++];
      item.platform = await probeSitePlatform(item.url, timeoutMs);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, out.length) }, worker));
  return out;
}
