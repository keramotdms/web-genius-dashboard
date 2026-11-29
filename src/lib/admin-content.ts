import { db, ensureSchema } from "@/lib/db";
import type { InstructionItem, InstructionSection, Quote } from "@/lib/types";
import { loadDashboardData } from "@/lib/orders-store";

/**
 * Admin-managed content layer.
 *
 * Three sources are merged over the sheet-synced data at read time:
 *   1. QuoteTemplate / InstructionSheetItem — rows added from the dashboard
 *   2. HiddenSheetItem — tombstones for sheet-synced items the admin deleted;
 *      they stay hidden across every sheet re-sync (the sheet still contains
 *      them, the dashboard never shows them again)
 *
 * Every read is a fresh merge (never mutates the cached sheet object), and any
 * database failure degrades gracefully to the sheet-only view.
 */

/** stable key of a sheet-synced instruction item (link is always present) */
export function sheetInstructionKey(section: string, link: string): string {
  return `sheet:${section}::${link}`;
}

/** sheet quote ids come from the parser as "quote-<column>" */
export function isSheetQuoteId(id: string): boolean {
  return /^quote-\d+$/.test(id);
}

/** sheet instruction item ids are prefixed so manual DB ids can't collide */
export function isSheetInstructionId(id: string): boolean {
  return id.startsWith("sheet:");
}

async function getHiddenKinds(kind: string): Promise<Set<string>> {
  try {
    await ensureSchema();
    const rows = await db.hiddenSheetItem.findMany({ where: { kind } });
    return new Set(rows.map((r) => r.key));
  } catch (e) {
    console.error(`Could not load hidden ${kind} keys:`, e);
    return new Set();
  }
}

/** tombstone a sheet-synced item so re-syncs never resurrect it */
export async function hideSheetItem(kind: string, key: string): Promise<void> {
  await ensureSchema();
  await db.hiddenSheetItem.upsert({
    where: { key },
    update: {},
    create: { kind, key },
  });
}

/* ---------------- quotations ---------------- */

export async function getMergedQuotes(sheetQuotes: Quote[]): Promise<Quote[]> {
  const hidden = await getHiddenKinds("quote");
  const sheet = hidden.size ? sheetQuotes.filter((q) => !hidden.has(q.id)) : sheetQuotes;
  let manual: Quote[] = [];
  try {
    await ensureSchema();
    const rows = await db.quoteTemplate.findMany({ orderBy: { createdAt: "desc" } });
    manual = rows.map((r) => ({ id: r.id, title: r.title, body: r.body, custom: true }));
  } catch (e) {
    console.error("Could not load manual quotation templates:", e);
  }
  return [...sheet, ...manual];
}

export async function createQuoteTemplate(title: string, body: string): Promise<Quote> {
  await ensureSchema();
  const row = await db.quoteTemplate.create({ data: { title, body } });
  return { id: row.id, title: row.title, body: row.body, custom: true };
}

export async function deleteQuote(id: string): Promise<"manual" | "sheet" | null> {
  await ensureSchema();
  const manual = await db.quoteTemplate.findUnique({ where: { id } });
  if (manual) {
    await db.quoteTemplate.delete({ where: { id } });
    return "manual";
  }
  if (isSheetQuoteId(id)) {
    await hideSheetItem("quote", id);
    return "sheet";
  }
  return null;
}

/* ---------------- instruction sheets ---------------- */

export async function getMergedInstructions(sheetSections: InstructionSection[]): Promise<InstructionSection[]> {
  const hidden = await getHiddenKinds("instruction");
  let manual: (InstructionSheetItemRow & { custom: true })[] = [];
  try {
    await ensureSchema();
    const rows = await db.instructionSheetItem.findMany({ orderBy: [{ createdAt: "asc" }] });
    manual = rows.map((r) => ({ ...r, custom: true as const }));
  } catch (e) {
    console.error("Could not load manual instruction items:", e);
  }

  const bySection = new Map<string, InstructionSection>();
  // sheet sections keep their sheet order; items carry the parser's stable ids
  for (const sec of sheetSections) {
    const items = hidden.size ? sec.items.filter((it) => !hidden.has(it.id)) : sec.items;
    bySection.set(sec.section, {
      section: sec.section,
      items: items.map((it) => ({
        ...it,
        id: it.id || sheetInstructionKey(sec.section, it.link),
      })),
    });
  }
  // manual items join their section (existing sheet section or a new one at the end)
  for (const row of manual) {
    if (hidden.has(row.id)) continue; // tombstoned manual item (safety net)
    const item: InstructionItem = {
      id: row.id,
      title: row.title,
      link: row.link,
      note: row.note || undefined,
      custom: true,
    };
    const existing = bySection.get(row.section);
    if (existing) existing.items.push(item);
    else bySection.set(row.section, { section: row.section, items: [item] });
  }

  return [...bySection.values()].filter((s) => s.items.length > 0);
}

interface InstructionSheetItemRow {
  id: string;
  section: string;
  title: string;
  link: string;
  note: string;
}

export async function createInstructionItem(
  section: string,
  title: string,
  link: string,
  note: string
): Promise<InstructionItem> {
  await ensureSchema();
  const row = await db.instructionSheetItem.create({
    data: { section, title, link, note },
  });
  return { id: row.id, title: row.title, link: row.link, note: row.note || undefined, custom: true };
}

/** delete one item: manual rows are removed, sheet items are tombstoned */
export async function deleteInstructionItem(id: string): Promise<"manual" | "sheet" | null> {
  await ensureSchema();
  const manual = await db.instructionSheetItem.findUnique({ where: { id } });
  if (manual) {
    await db.instructionSheetItem.delete({ where: { id } });
    return "manual";
  }
  if (isSheetInstructionId(id)) {
    await hideSheetItem("instruction", id);
    return "sheet";
  }
  return null;
}

/* ---------------- edit operations (dashboard-added rows only) ---------------- */

/** edit a dashboard-added quotation template (sheet-synced ones are immutable) */
export async function updateQuoteTemplate(id: string, title: string, body: string): Promise<Quote | null> {
  await ensureSchema();
  const row = await db.quoteTemplate.findUnique({ where: { id } });
  if (!row) return null;
  const updated = await db.quoteTemplate.update({ where: { id }, data: { title, body } });
  return { id: updated.id, title: updated.title, body: updated.body, custom: true };
}

export interface InstructionItemPatch {
  section?: string;
  title?: string;
  link?: string;
  note?: string;
}

/** edit a dashboard-added instruction item (sheet-synced items are immutable) */
export async function updateInstructionItem(id: string, patch: InstructionItemPatch): Promise<InstructionItem | null> {
  await ensureSchema();
  const row = await db.instructionSheetItem.findUnique({ where: { id } });
  if (!row) return null;
  const updated = await db.instructionSheetItem.update({
    where: { id },
    data: {
      ...(patch.section !== undefined ? { section: patch.section } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.link !== undefined ? { link: patch.link } : {}),
      ...(patch.note !== undefined ? { note: patch.note } : {}),
    },
  });
  return { id: updated.id, title: updated.title, link: updated.link, note: updated.note || undefined, custom: true };
}

/* ---------------- admin CMS overview ---------------- */

export interface AdminOverrideRow {
  url: string;
  platform: string;
  websiteCategory: string;
  businessCategory: string;
  labels: string[];
  createdAt: string;
}

export interface AdminHiddenRow {
  kind: string;
  key: string;
  createdAt: string;
}

export interface AdminOverview {
  counts: {
    customSites: number;
    overrides: number;
    customQuotes: number;
    customInstructions: number;
    hiddenQuotes: number;
    hiddenInstructions: number;
    messages: number;
  };
  overrides: AdminOverrideRow[];
  hidden: AdminHiddenRow[];
}

/**
 * One aggregate read for the Admin CMS "System" panel: what lives in the
 * database on top of the sheet (dashboard rows, manual site fixes, tombstones,
 * team messages). Everything serialises to plain JSON-safe shapes.
 */
export async function getAdminOverview(): Promise<AdminOverview> {
  await ensureSchema();
  const [customSites, overrideRows, customQuotes, customInstructions, hiddenQuotes, hiddenInstructions, messages, hiddenRows] =
    await Promise.all([
      db.customSite.count(),
      db.siteOverride.findMany({ orderBy: { createdAt: "desc" } }),
      db.quoteTemplate.count(),
      db.instructionSheetItem.count(),
      db.hiddenSheetItem.count({ where: { kind: "quote" } }),
      db.hiddenSheetItem.count({ where: { kind: "instruction" } }),
      db.message.count(),
      db.hiddenSheetItem.findMany({ orderBy: { createdAt: "desc" } }),
    ]);
  return {
    counts: {
      customSites,
      overrides: overrideRows.length,
      customQuotes,
      customInstructions,
      hiddenQuotes,
      hiddenInstructions,
      messages,
    },
    overrides: overrideRows.map((r) => ({
      url: r.url,
      platform: r.platform,
      websiteCategory: r.websiteCategory,
      businessCategory: r.businessCategory,
      labels: r.labels ?? [],
      createdAt: r.createdAt.toISOString(),
    })),
    hidden: hiddenRows.map((r) => ({ kind: r.kind, key: r.key, createdAt: r.createdAt.toISOString() })),
  };
}

/* ---------------- restore (un-tombstone) ---------------- */

/**
 * Remove a tombstone so the sheet-synced item shows up again on the next
 * re-sync. Used by the Admin CMS "System" panel to undo accidental hides.
 */
export async function restoreHiddenItem(key: string): Promise<boolean> {
  await ensureSchema();
  const res = await db.hiddenSheetItem.deleteMany({ where: { key } });
  return res.count > 0;
}

/**
 * Delete a whole sheet (section):
 *  - manual rows under it are removed
 *  - sheet-synced items under it are tombstoned (resolved from the cached
 *    sheet data, so the client never has to send keys)
 */
export async function deleteInstructionSection(
  section: string
): Promise<"manual" | "sheet" | "mixed" | null> {
  await ensureSchema();
  const manualRows = await db.instructionSheetItem.findMany({ where: { section } });
  const sheetData = await loadDashboardData().catch(() => null);
  const sheetSection = sheetData?.instructions.find((s) => s.section === section);

  if (!manualRows.length && !sheetSection) return null;

  let manual = false;
  let sheet = false;
  if (manualRows.length) {
    await db.instructionSheetItem.deleteMany({ where: { section } });
    manual = true;
  }
  if (sheetSection) {
    for (const item of sheetSection.items) {
      await hideSheetItem("instruction", item.id || sheetInstructionKey(section, item.link));
    }
    sheet = true;
  }
  return manual && sheet ? "mixed" : manual ? "manual" : "sheet";
}
