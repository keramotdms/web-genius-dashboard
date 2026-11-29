/**
 * Unit check for the library dedupe fix — feeds getMergedReferences the exact
 * 10 duplicate pairs found in production (sheet row + custom row) plus a few
 * spelling variants, and asserts each site survives exactly once with the
 * right platform and no dangling custom identity.
 */
import { getMergedReferences, normalizeSiteUrl } from "../src/lib/reference-sites";
import type { RefSite } from "../src/lib/types";

function sheet(url: string, platform: string, wc: string, bc: string): RefSite {
  return { url, platform, websiteCategory: wc, businessCategory: bc, category: bc };
}
function custom(url: string, platform: string, wc: string, bc: string): RefSite {
  return { url, platform, websiteCategory: wc, businessCategory: bc, category: bc, custom: true, id: `custom-${Math.random().toString(36).slice(2, 8)}` };
}

// exact production duplicates (first row of each pair = the sheet-synced row)
const pairs: RefSite[] = [
  sheet("https://www.grandeluxecollection.com/", "Shopify", "E-commerce Based (Product)", "Fashion"),
  custom("https://www.grandeluxecollection.com/", "Other", "E-commerce Based (Product)", "Fashion"),
  sheet("https://wideopenclothing.com.au/", "Shopify", "E-commerce Based (Product)", "Fashion"),
  custom("https://wideopenclothing.com.au/", "Other", "E-commerce Based (Product)", "Fashion"),
  sheet("https://memotivo.net/en", "Shopify", "E-commerce Based (Product)", "Fashion"),
  custom("https://memotivo.net/en", "Other", "E-commerce Based (Product)", "Fashion"),
  sheet("https://classiclandscaping.com/", "WordPress", "Professional Service-Based", "Gardening & Landscaping Services"),
  custom("https://classiclandscaping.com/", "Other", "Professional Service-Based", "Gardening & Landscaping Services"),
  sheet("https://www.gifts4everyshift.com/", "Wix", "E-commerce Based (Product)", "Gifts & Seasonal"),
  custom("https://www.gifts4everyshift.com/", "Other", "E-commerce Based (Product)", "Gifts & Seasonal"),
  sheet("https://www.wellnessbeyondthechair.com/", "Wix", "Professional Service-Based", "Hair Salon & Styling"),
  custom("https://www.wellnessbeyondthechair.com/", "Other", "Professional Service-Based", "Hair Salon & Styling"),
  sheet("https://agasiaura.ca/", "Wix", "Professional Service-Based", "Hair Salon & Styling"),
  custom("https://agasiaura.ca/", "Other", "Professional Service-Based", "Hair Salon & Styling"),
  sheet("https://www.safespacecounselingservices.com/", "Wix", "Professional Service-Based", "Mental Health & Counseling"),
  custom("https://www.safespacecounselingservices.com/", "Other", "Professional Service-Based", "Mental Health & Counseling"),
  sheet("https://semexpertdm1.wixsite.com/jamn-crew", "Wix", "Portfolio (Personal / Creative)", "General Business"),
  custom("https://semexpertdm1.wixsite.com/jamn-crew", "Wix", "Portfolio (Personal / Creative)", "General Business"),
  sheet("https://www.claimprohq.com/", "Wix", "Professional Service-Based", "Insurance Services"),
  custom("https://www.claimprohq.com/", "Other", "Professional Service-Based", "Insurance Services"),
  // spelling variants that must also merge
  sheet("http://cadeaubon.nl/", "Wix", "E-commerce Based (Product)", "Gifts & Seasonal"),
  custom("https://www.cadeaubon.nl", "Other", "", ""),
  // a clean custom-only site must keep its identity + id
  custom("https://my-custom-site.example/", "Squarespace", "Landing Page", "General Business"),
  // a genuinely different path stays separate
  sheet("https://harrys-jewelry.com/", "Wix", "E-commerce Based (Product)", "Jewelry & Accessories"),
  sheet("https://harrys-jewelry.com/gallery/", "Wix", "E-commerce Based (Product)", "Jewelry & Accessories"),
];

function fail(msg: string): never {
  console.error("FAIL:", msg);
  process.exit(1);
}

// normalization sanity
const cases: Array<[string, string]> = [
  ["https://www.Acme.com/About/", "acme.com/about"],
  ["http://acme.com:80", "acme.com"],
  ["https://acme.com:443/?utm=x#top", "acme.com"],
  ["https://www2.acme.com", "www2.acme.com"],
  ["HTTPS://ACME.COM", "acme.com"],
];
for (const [input, want] of cases) {
  const got = normalizeSiteUrl(input);
  if (got !== want) fail(`normalizeSiteUrl(${input}) = ${got}, want ${want}`);
}

const merged = await getMergedReferences(pairs);

// every site key must appear exactly once
const keyCounts = new Map<string, number>();
for (const r of merged) keyCounts.set(normalizeSiteUrl(r.url), (keyCounts.get(normalizeSiteUrl(r.url)) ?? 0) + 1);
for (const [k, n] of keyCounts) if (n > 1) fail(`duplicate key still present: ${k} (x${n})`);

// the 10 production pairs merged to the sheet row (real platform, no custom flag)
const expectations: Array<[string, string]> = [
  ["grandeluxecollection.com", "Shopify"],
  ["wideopenclothing.com.au", "Shopify"],
  ["memotivo.net/en", "Shopify"],
  ["classiclandscaping.com", "WordPress"],
  ["gifts4everyshift.com", "Wix"],
  ["wellnessbeyondthechair.com", "Wix"],
  ["agasiaura.ca", "Wix"],
  ["safespacecounselingservices.com", "Wix"],
  ["semexpertdm1.wixsite.com/jamn-crew", "Wix"],
  ["claimprohq.com", "Wix"],
  ["cadeaubon.nl", "Wix"],
];
for (const [frag, platform] of expectations) {
  const row = merged.find((r) => normalizeSiteUrl(r.url) === frag);
  if (!row) fail(`merged row missing: ${frag}`);
  if (row.platform !== platform) fail(`${frag}: platform ${row.platform}, want ${platform}`);
  if (row.custom) fail(`${frag}: custom identity should be dropped on a sheet-backed row`);
  if (row.websiteCategory === "") fail(`${frag}: websiteCategory should be filled from the pair`);
}

// custom-only site keeps identity
const mine = merged.find((r) => normalizeSiteUrl(r.url) === "my-custom-site.example");
if (!mine || !mine.custom || !mine.id) fail("custom-only site lost its identity");

// genuinely different paths stay separate
const harrys = merged.filter((r) => normalizeSiteUrl(r.url).startsWith("harrys-jewelry.com"));
if (harrys.length !== 2) fail(`harrys-jewelry paths should stay separate, got ${harrys.length}`);

console.log(`input rows: ${pairs.length} → merged rows: ${merged.length}`);
console.log("PASS: duplicates merge, platforms win, identities correct");
