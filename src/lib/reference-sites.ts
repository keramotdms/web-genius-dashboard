import { db, ensureSchema } from "@/lib/db";
import { classifyCoreSub } from "@/lib/site-taxonomy";
import type { RefSite } from "@/lib/types";

/**
 * Reference-website persistence helpers.
 *
 * The library has two sources:
 *   1. sheet-synced sites (parsed from the References sheet, classified by rules)
 *   2. custom sites added from the dashboard (CustomSite table)
 * plus a manual override layer (SiteOverride table) keyed by URL that fixes the
 * platform, website category, business-name category AND big-client labels of
 * ANY site — sheet or custom — and survives re-syncs. Empty override fields
 * mean "no manual fix for this level" and are ignored when merging.
 *
 * On top of every merge the NEW drill-down taxonomy is derived: coreCategory +
 * subCategory come from classifyCoreSub (stored new-sub name → legacy rule map
 * → "Out of the Box" + review), so admin fixes and AI migrations written as a
 * new sub name simply win on the next sync.
 */

export interface SiteCategoryPatch {
  platform?: string;
  websiteCategory?: string;
  businessCategory?: string;
  labels?: string[];
}

/** websites added manually from the dashboard, stored in the app database */
export async function getCustomSites(): Promise<RefSite[]> {
  try {
    await ensureSchema();
    const rows = await db.customSite.findMany({ orderBy: { createdAt: "desc" } });
    return rows.map((r) => ({
      id: r.id,
      platform: r.platform,
      websiteCategory: r.websiteCategory,
      businessCategory: r.businessCategory,
      category: r.category || r.businessCategory,
      url: r.url,
      labels: r.labels ?? [],
      custom: true,
    }));
  } catch (e) {
    console.error("Could not load custom websites:", e);
    return [];
  }
}

/** manual fixes (platform + categories + labels), keyed by lowercased URL */
export async function getOverrides(): Promise<Map<string, SiteCategoryPatch>> {
  try {
    await ensureSchema();
    const rows = await db.siteOverride.findMany();
    return new Map(
      rows.map((r) => [
        r.url.toLowerCase(),
        {
          platform: (r as { platform?: string }).platform ?? "",
          websiteCategory: r.websiteCategory,
          businessCategory: r.businessCategory,
          labels: r.labels ?? [],
        },
      ])
    );
  } catch (e) {
    console.error("Could not load site overrides:", e);
    return new Map();
  }
}

/** apply the override layer (returns a fresh array; input is never mutated) */
export function applyOverrides(refs: RefSite[], overrides: Map<string, SiteCategoryPatch>): RefSite[] {
  if (!overrides.size) return refs;
  return refs.map((r) => {
    const ov = overrides.get(r.url.toLowerCase());
    if (!ov) return r;
    return {
      ...r,
      platform: ov.platform || r.platform,
      websiteCategory: ov.websiteCategory || r.websiteCategory,
      businessCategory: ov.businessCategory || r.businessCategory,
      labels: ov.labels && ov.labels.length ? ov.labels : (r.labels ?? []),
    };
  });
}

/** attach the derived new-taxonomy fields (fresh array, input untouched) */
export function withCoreSub(refs: RefSite[]): RefSite[] {
  return refs.map((r) => {
    const cls = classifyCoreSub(r.websiteCategory, r.businessCategory);
    return { ...r, coreCategory: cls.coreCategory, subCategory: cls.subCategory, subSource: cls.source };
  });
}

/** sheet refs + custom sites, with the override + new-taxonomy layers applied */
export async function getMergedReferences(sheetRefs: RefSite[]): Promise<RefSite[]> {
  const [customSites, overrides] = await Promise.all([getCustomSites(), getOverrides()]);
  return withCoreSub(applyOverrides([...sheetRefs, ...customSites], overrides));
}

/**
 * Remove the manual override for one URL so the site falls back to its
 * sheet-synced classification (Admin CMS "Library" revert action). Only
 * touches the override layer — custom sites ARE their own source of truth and
 * have nothing to revert.
 */
export async function clearSiteOverride(url: string): Promise<boolean> {
  await ensureSchema();
  const res = await db.siteOverride.deleteMany({ where: { url: url.toLowerCase() } });
  return res.count > 0;
}

/**
 * Set platform / website category / business category / labels for one website
 * URL.
 * - if the URL is a stored custom site, its row is updated directly
 * - otherwise (sheet-synced site) an override row is upserted
 * Only the provided fields are written; omitted fields keep their value.
 */
export async function setSiteCategory(url: string, patch: SiteCategoryPatch): Promise<boolean> {
  await ensureSchema();
  const key = url.toLowerCase();
  const existing = await db.customSite.findFirst({ where: { url: key } });
  if (existing) {
    await db.customSite.update({
      where: { id: existing.id },
      data: {
        ...(patch.platform !== undefined ? { platform: patch.platform } : {}),
        ...(patch.websiteCategory !== undefined ? { websiteCategory: patch.websiteCategory } : {}),
        ...(patch.businessCategory !== undefined ? { businessCategory: patch.businessCategory } : {}),
        ...(patch.labels !== undefined ? { labels: patch.labels } : {}),
      },
    });
    return true;
  }

  // sheet-synced site: an override row only exists if someone edited this site
  // before; for a fresh override the untouched levels stay empty ("no fix")
  const prior = await db.siteOverride.findUnique({ where: { url: key } });
  if (prior) {
    await db.siteOverride.update({
      where: { url: key },
      data: {
        ...(patch.platform !== undefined ? { platform: patch.platform } : {}),
        ...(patch.websiteCategory !== undefined ? { websiteCategory: patch.websiteCategory } : {}),
        ...(patch.businessCategory !== undefined ? { businessCategory: patch.businessCategory } : {}),
        ...(patch.labels !== undefined ? { labels: patch.labels } : {}),
      },
    });
  } else {
    await db.siteOverride.create({
      data: {
        url: key,
        platform: patch.platform ?? "",
        websiteCategory: patch.websiteCategory ?? "",
        businessCategory: patch.businessCategory ?? "",
        labels: patch.labels ?? [],
      },
    });
  }
  return true;
}
