/**
 * Service-line split + monthly aggregation helpers.
 *
 * The sales sheet's "Service Type" column holds the product line of each
 * order. The team's core line is the CMS platforms (WordPress, Wix, Shopify,
 * Squarespace, Webflow); everything else — "Custom Website Development" today,
 * SEO / graphics / content tomorrow — counts as "Others". Cross-sell is the
 * sheet's own vocabulary: an order whose "Order Source" is "Cross_Sell" is an
 * extra service sold to an existing client.
 *
 * These helpers are shared by the live dashboard (computeDashboard) and the
 * monthly snapshot store (history), so both always classify identically.
 */
import type { MemberPerf, SalesOrder } from "./types";

/** The service lines the CMS Sales Team primarily sells. */
export const CMS_PLATFORMS = ["WordPress", "Wix", "Shopify", "Squarespace", "Webflow"] as const;

/** Sheet spelling variants → the canonical platform name ("Wordpress" → "WordPress"). */
export function normalizeService(service: string): string {
  const s = (service || "").trim();
  if (!s) return "Other";
  if (s.toLowerCase().startsWith("word")) return "WordPress";
  return s;
}

/** CMS platform order? Everything else (incl. unknown future lines) is "Others". */
export function isCmsServiceLine(service: string): boolean {
  const s = normalizeService(service).toLowerCase();
  return CMS_PLATFORMS.some((p) => p.toLowerCase() === s);
}

/** Cross-sell order? Matches "Cross_Sell", "Cross Sell", "Cross-Sell". */
export function isCrossSellSource(source: string): boolean {
  return /cross/i.test(source || "");
}

/** "2026-11-05" → "2026-11"; "" when the date is missing/unparseable. */
export function monthKeyOfDate(date: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(date || "");
  return m ? `${m[1]}-${m[2]}` : "";
}

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/**
 * "November 2026 Sales Dashboard" → "2026-11". Tolerates the sheet's label
 * spacing/casing; "" when no month name + year can be found.
 */
export function monthKeyFromLabel(label: string): string {
  const m = /([a-z]+)\D*(\d{4})/i.exec(label || "");
  if (!m) return "";
  const idx = MONTHS.indexOf(m[1].toLowerCase());
  if (idx < 0) return "";
  return `${m[2]}-${String(idx + 1).padStart(2, "0")}`;
}

/** "2026-11" → "November 2026" (used by the history UI when a label is missing). */
export function labelFromMonthKey(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey || "");
  if (!m) return monthKey;
  const name = MONTHS[Number(m[2]) - 1];
  return name ? `${name[0].toUpperCase()}${name.slice(1)} ${m[1]}` : monthKey;
}

/** The three split totals for one order — folded into a member's row. */
export function splitOf(o: Pick<SalesOrder, "service" | "source" | "amount">): {
  cms: number;
  other: number;
  cross: number;
} {
  const cms = isCmsServiceLine(o.service);
  return {
    cms: cms ? o.amount : 0,
    other: cms ? 0 : o.amount,
    cross: isCrossSellSource(o.source) ? o.amount : 0,
  };
}

/** A zeroed per-member split block (used when creating empty member rows). */
export function emptySplit(): Pick<MemberPerf, "cmsSales" | "otherSales" | "crossSales"> {
  return { cmsSales: 0, otherSales: 0, crossSales: 0 };
}

/** Round to 1 decimal — same precision as the rest of the dashboard numbers. */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
