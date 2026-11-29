"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "@/hooks/use-toast";
import { useAdmin } from "@/hooks/use-admin";
import type { DashboardData, RefSite } from "@/lib/types";
import {
  classifySite,
  CORE_CATEGORIES,
  CORE_PLATFORMS,
  OUT_OF_THE_BOX,
  SUB_CATEGORIES,
  SUB_CATEGORY_GROUPS,
  WEBSITE_CATEGORIES,
  SITE_LABELS,
  isGenericBusiness,
  isValidWebsiteCategory,
  shortWebsiteCategory,
  shortSubCategory,
  subsOfCore,
} from "@/lib/site-taxonomy";
import { hostOf, platformClass, siteLabelClass, websiteCategoryClass } from "@/components/dashboard/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  BookOpenCheck,
  Check,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Layers,
  Library,
  Lightbulb,
  ListChecks,
  Pencil,
  Plus,
  Radar,
  Search,
  Tag,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";

interface MatchResult {
  url: string;
  platform: string;
  category: string;
  websiteCategory?: string;
  businessCategory?: string;
  reason: string;
}

interface WebResult {
  url: string;
  name: string;
  snippet: string;
}

interface ImportResult {
  imported: number;
  alreadyInLibrary: number;
  duplicatesInFile: number;
  missingUrl: number;
  invalidCount: number;
  invalid: Array<{ row: number; value: string; reason: string }>;
  totalRows: number;
}

const PLATFORM_OPTIONS = CORE_PLATFORMS;
const DEFAULT_WEBSITE_CATEGORY = "Professional Service-Based Website";

function guessPlatform(url: string): string {
  const t = url.toLowerCase();
  if (t.includes("myshopify") || t.includes("shopify")) return "Shopify";
  if (/wordpress|wp-content|wp-admin/.test(t)) return "WordPress";
  if (/wixsite|\.wix\./.test(t)) return "Wix";
  if (/squarespace|sqsp\.cn/.test(t)) return "Squarespace";
  if (/webflow/.test(t)) return "Webflow";
  if (/leadconnector|highlevel|msgsndr|gohighlevel/.test(t)) return "GHL";
  return "Other";
}

function Pill({
  active,
  onClick,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-primary"
      }`}
    >
      {children}
    </button>
  );
}

/** Sub-category picker: type your own OR pick from the grouped suggestion list.
 * (Grouped by the NEW drill-down cores — replaces the legacy business-name list.) */
function BusinessPicker({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [lastValue, setLastValue] = useState(value);

  // adjust stored text when the parent resets the value (React's
  // "adjust state during render" pattern — no effect needed)
  if (value !== lastValue) {
    setLastValue(value);
    setText(value);
  }

  const matches = useMemo(() => {
    const t = text.trim().toLowerCase();
    if (!t) return SUB_CATEGORIES.slice(0, 8);
    return SUB_CATEGORIES.filter((b) => b.toLowerCase().includes(t)).slice(0, 8);
  }, [text]);

  return (
    <div className="relative">
      <Input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        aria-label="Sub-category"
        aria-expanded={open && matches.length > 0}
        role="combobox"
        aria-controls="business-suggestions"
        placeholder={placeholder ?? "e.g. Grocery, Organic Food & Beverages…"}
        autoComplete="off"
      />
      {open && matches.length > 0 && (
        <div id="business-suggestions" role="listbox" className="absolute z-50 mt-1 max-h-56 w-full overflow-auto rounded-md border bg-card shadow-lg">
          {matches.map((b) => (
            <button
              key={b}
              type="button"
              role="option"
              aria-selected={text === b}
              className="block w-full px-3 py-1.5 text-left text-sm text-foreground/80 hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
              onMouseDown={(e) => {
                e.preventDefault();
                setText(b);
                onChange(b);
                setOpen(false);
              }}
              onClick={() => {
                // keyboard path — Enter/Space fires click, not mousedown
                setText(b);
                onChange(b);
                setOpen(false);
              }}
            >
              {b}
            </button>
          ))}
        </div>
      )}
      <p className="mt-1 text-[11px] text-muted-foreground">
        Pick a sub-category from the list or type your own — anything like “Food delivery service” works.
      </p>
    </div>
  );
}

/** Multi-select chips for the big-client labels. */
function LabelChips({
  selected,
  onToggle,
}: {
  selected: string[];
  onToggle: (label: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {SITE_LABELS.map((label) => {
        const active = selected.includes(label);
        return (
          <button
            key={label}
            type="button"
            onClick={() => onToggle(label)}
            aria-pressed={active}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
              active
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-primary"
            }`}
          >
            <Tag className="mr-1 inline h-3 w-3" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Drill-down navigation card (CMS / core / sub-category).
 * Accessibility contract (the 60-30-10 rule from the color pass): the accent
 * treatment is reserved for the SELECTED action point; a selected card shows a
 * check icon + strong count badge so low-vision users catch the active state
 * without relying on color alone. Zero-count cards stay visible but dimmed.
 */
function NavCard({
  active,
  dimmed,
  onClick,
  title,
  count,
}: {
  active: boolean;
  dimmed?: boolean;
  onClick: () => void;
  title: string;
  count: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-left transition-[color,background-color,border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
        active
          ? "border-primary bg-primary text-primary-foreground shadow-sm"
          : dimmed
            ? "border-border/70 bg-card/60 text-muted-foreground/70 hover:border-primary/40 hover:text-foreground"
            : "border-border bg-card text-foreground hover:border-primary/50 hover:bg-primary/[0.06]"
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold leading-tight">{title}</span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
            active ? "bg-primary-foreground/25 text-primary-foreground" : "bg-primary/10 text-primary"
          }`}
        >
          {count}
        </span>
        {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
      </span>
    </button>
  );
}

/** One row of the review panel: an unresolved site with its own sub-picker. */
function ReviewRow({
  site,
  onPick,
}: {
  site: RefSite;
  onPick: (site: RefSite, sub: string) => void;
}) {
  const [choice, setChoice] = useState("");
  return (
    <li className="flex flex-col gap-2 rounded-lg border bg-card p-2.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground/80">{site.businessCategory || hostOf(site.url)}</p>
        <p className="truncate text-xs text-muted-foreground">
          {site.platform} · {hostOf(site.url)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Select value={choice} onValueChange={setChoice}>
          <SelectTrigger className="h-9 w-[280px] max-w-[60vw]">
            <SelectValue placeholder="Pick a sub-category…" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {SUB_CATEGORY_GROUPS.map((g) => (
              <div key={g.core}>
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{g.core}</p>
                {g.items.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </div>
            ))}
            <SelectItem value={OUT_OF_THE_BOX}>{OUT_OF_THE_BOX}</SelectItem>
          </SelectContent>
        </Select>
        <Button size="sm" disabled={!choice} onClick={() => onPick(site, choice)}>
          Save
        </Button>
      </div>
    </li>
  );
}

export default function References({ data, reload }: { data: DashboardData; reload?: () => void }) {
  // ── admin gate: only signed-in admins may change the library ──
  const admin = useAdmin((s) => s.admin);
  // ── filters: the drill-down path CMS → Core → Sub + Label (+ search) ──
  const [platform, setPlatform] = useState("All");
  const [coreCat, setCoreCat] = useState("All"); // "All" | one of the 8 cores | OUT_OF_THE_BOX
  const [subCat, setSubCat] = useState("All"); // "All" | one sub | OUT_OF_THE_BOX
  const [labelFilter, setLabelFilter] = useState("All");
  const [q, setQ] = useState("");
  const [requirement, setRequirement] = useState("");
  const [finding, setFinding] = useState(false);
  const [matches, setMatches] = useState<MatchResult[] | null>(null);
  const [web, setWeb] = useState<WebResult[]>([]);

  // ── add-website dialog state ──
  const [addOpen, setAddOpen] = useState(false);
  const [newUrl, setNewUrl] = useState("");
  const [newPlatform, setNewPlatform] = useState("Shopify");
  const [newWebsite, setNewWebsite] = useState("E-commerce Based (Product Selling) Website");
  const [newBusiness, setNewBusiness] = useState("");
  const [newLabels, setNewLabels] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // ── delete confirmation ──
  const [deletingSite, setDeletingSite] = useState<RefSite | null>(null);

  // ── show-more pagination (renders 60 cards at a time, keeps the DOM small) ──
  const REF_PAGE = 60;
  const [shownCount, setShownCount] = useState(REF_PAGE);

  // ── edit dialog state ──
  const [editSite, setEditSite] = useState<RefSite | null>(null);
  const [editPlatform, setEditPlatform] = useState("Other");
  const [editWebsite, setEditWebsite] = useState(DEFAULT_WEBSITE_CATEGORY);
  const [editBusiness, setEditBusiness] = useState("");
  const [editLabels, setEditLabels] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  // ── CSV import dialog state ──
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [pasteCsv, setPasteCsv] = useState("");
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  // ── NEW-taxonomy migration + CMS detection + review panel (admin) ──
  const [migrateBusy, setMigrateBusy] = useState(false);
  const [detectBusy, setDetectBusy] = useState(false);
  const [detectProgress, setDetectProgress] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewSites = useMemo(() => data.references.filter((r) => r.subSource === "review"), [data.references]);
  const otherSites = useMemo(() => data.references.filter((r) => r.platform === "Other"), [data.references]);

  // ── shareable drill-down state (?cms=&core=&sub=&q=) ──
  const [urlHydrated, setUrlHydrated] = useState(false);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const cms = sp.get("cms");
    const core = sp.get("core");
    const sub = sp.get("sub");
    const query = sp.get("q");
    if (cms && [...CORE_PLATFORMS, "All"].includes(cms)) setPlatform(cms);
    if (core && [...CORE_CATEGORIES, OUT_OF_THE_BOX, "All"].includes(core)) setCoreCat(core);
    if (sub && [...SUB_CATEGORIES, OUT_OF_THE_BOX, "All"].includes(sub)) setSubCat(sub);
    if (query) setQ(query);
    setUrlHydrated(true);
  }, []);
  useEffect(() => {
    if (!urlHydrated) return;
    // start from the CURRENT query so params owned by other levels
    // (?tab= at the top level) survive our rewrite
    const sp = new URLSearchParams(window.location.search);
    if (platform !== "All") sp.set("cms", platform); else sp.delete("cms");
    if (coreCat !== "All") sp.set("core", coreCat); else sp.delete("core");
    if (subCat !== "All") sp.set("sub", subCat); else sp.delete("sub");
    if (q.trim()) sp.set("q", q.trim()); else sp.delete("q");
    const search = sp.toString();
    window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
  }, [urlHydrated, platform, coreCat, subCat, q]);

  const toggleLabel = (list: string[], setList: (v: string[]) => void, label: string) => {
    setList(list.includes(label) ? list.filter((l) => l !== label) : [...list, label]);
  };

  // auto-detect CMS + suggested categories from the pasted URL
  const onUrlChange = (value: string) => {
    setNewUrl(value);
    const m = value.match(/https?:\/\/[^\s"'<>)]+/i);
    if (m) {
      const p = guessPlatform(m[0]);
      const cls = classifySite(p, "", m[0]);
      setNewPlatform(p);
      setNewWebsite(cls.websiteCategory);
      setNewBusiness(isGenericBusiness(cls.businessCategory) ? "" : cls.businessCategory);
    }
  };

  const openAddDialog = () => {
    setNewUrl("");
    setNewPlatform("Shopify");
    setNewWebsite("E-commerce Based (Product Selling) Website");
    setNewBusiness("");
    setNewLabels([]);
    setAddOpen(true);
  };

  const saveWebsite = async () => {
    if (!/^https?:\/\//i.test(newUrl.trim())) {
      toast({ title: "URL needed", description: "Paste the full website link (starting with https://…)", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/websites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: newUrl.trim(),
          platform: newPlatform,
          websiteCategory: newWebsite,
          businessCategory: newBusiness,
          labels: newLabels,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not save");
      toast({
        title: json.exists ? "Already in your library" : "Website added",
        description: json.exists
          ? "This URL was already saved earlier."
          : `${json.site.platform} · ${shortWebsiteCategory(json.site.websiteCategory)} · ${json.site.businessCategory}`,
      });
      setAddOpen(false);
      reload?.();
    } catch (e) {
      toast({ title: "Save failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openEditDialog = (site: RefSite) => {
    setEditSite(site);
    setEditPlatform(CORE_PLATFORMS.includes(site.platform) ? site.platform : "Other");
    setEditWebsite(isValidWebsiteCategory(site.websiteCategory) ? site.websiteCategory : DEFAULT_WEBSITE_CATEGORY);
    setEditBusiness(site.businessCategory || "");
    setEditLabels(site.labels ?? []);
    setSavingEdit(false);
  };

  const saveEdit = async () => {
    if (!editSite) return;
    setSavingEdit(true);
    try {
      const res = await fetch("/api/websites", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: editSite.url,
          platform: editPlatform,
          websiteCategory: editWebsite,
          businessCategory: editBusiness,
          labels: editLabels,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not update");
      toast({
        title: "Category updated",
        description: `${hostOf(editSite.url)} → ${shortWebsiteCategory(editWebsite)} · ${editBusiness || "auto"}${
          editLabels.length ? ` · ${editLabels.join(", ")}` : ""
        }`,
      });
      setEditSite(null);
      reload?.();
    } catch (e) {
      toast({ title: "Update failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setSavingEdit(false);
    }
  };

  const openImportDialog = () => {
    setImportFile(null);
    setPasteCsv("");
    setImportResult(null);
    setImportOpen(true);
  };

  const runImport = async () => {
    if (!importFile && !pasteCsv.trim()) {
      toast({
        title: "Nothing to import",
        description: "Choose a CSV file or paste the CSV text first.",
        variant: "destructive",
      });
      return;
    }
    setImporting(true);
    setImportResult(null);
    try {
      let res: Response;
      if (importFile) {
        const form = new FormData();
        form.append("file", importFile);
        res = await fetch("/api/websites/import", { method: "POST", body: form });
      } else {
        res = await fetch("/api/websites/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ csv: pasteCsv }),
        });
      }
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Import failed");
      const result: ImportResult = {
        imported: json.imported ?? 0,
        alreadyInLibrary: json.alreadyInLibrary ?? 0,
        duplicatesInFile: json.duplicatesInFile ?? 0,
        missingUrl: json.missingUrl ?? 0,
        invalidCount: json.invalidCount ?? 0,
        invalid: json.invalid ?? [],
        totalRows: json.totalRows ?? 0,
      };
      setImportResult(result);
      if (result.imported > 0) {
        toast({
          title: `${result.imported} website${result.imported === 1 ? "" : "s"} imported`,
          description: "CMS, website category and business name were auto-detected for every site.",
        });
        reload?.();
      } else {
        toast({
          title: "Nothing new to import",
          description:
            result.alreadyInLibrary > 0
              ? "All these websites are already in your library."
              : "No valid website links were found.",
        });
      }
    } catch (e) {
      toast({
        title: "Import failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setImporting(false);
    }
  };

  const deleteWebsite = async (site: RefSite) => {
    try {
      const row = { id: site.id };
      if (!row.id) throw new Error("Site not found");
      const del = await fetch(`/api/websites?id=${row.id}`, { method: "DELETE" });
      const dj = await del.json();
      if (!del.ok || !dj.ok) throw new Error(dj.error ?? "Could not delete");
      toast({ title: "Website removed", description: hostOf(site.url) });
      reload?.();
    } catch (e) {
      toast({ title: "Delete failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    }
  };

  // Level 1 — CMS counts (independent of other filters). The named platforms
  // ALWAYS show — even with 0 sites — in the team's order (WordPress, Shopify,
  // Wix, Squarespace, Webflow, GHL); "Other" (custom/unknown CMS) is kept
  // visible too so no library site ever hides from the drill-down.
  const platformOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of data.references) counts.set(r.platform, (counts.get(r.platform) ?? 0) + 1);
    const named = CORE_PLATFORMS.filter((p) => p !== "Other").map((p) => [p, counts.get(p) ?? 0] as [string, number]);
    const other = counts.get("Other") ?? 0;
    const extra = [...counts.entries()].filter(([p]) => !CORE_PLATFORMS.includes(p));
    return [["All", data.references.length] as [string, number], ...named, ["Other", other] as [string, number], ...extra];
  }, [data.references]);

  // Level 2 — core categories within the selected CMS (8 cores + Out of the
  // Box, every card visible even at 0 so the whole taxonomy is trustworthy)
  const coreOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of data.references) {
      if (platform !== "All" && r.platform !== platform) continue;
      const c = r.coreCategory || OUT_OF_THE_BOX;
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const total = [...counts.values()].reduce((s, c) => s + c, 0);
    return [["All", total] as [string, number], ...[...CORE_CATEGORIES, OUT_OF_THE_BOX].map((c) => [c, counts.get(c) ?? 0] as [string, number])];
  }, [data.references, platform]);

  // Level 3 — sub-categories within the selected CMS + core ("Out of the Box"
  // has no sub-level: its results render directly)
  const subOptions = useMemo(() => {
    if (coreCat === "All" || coreCat === OUT_OF_THE_BOX) return [] as Array<[string, number]>;
    const counts = new Map<string, number>();
    for (const r of data.references) {
      if (platform !== "All" && r.platform !== platform) continue;
      if (r.coreCategory !== coreCat) continue;
      counts.set(r.subCategory || OUT_OF_THE_BOX, (counts.get(r.subCategory || OUT_OF_THE_BOX) ?? 0) + 1);
    }
    const total = [...counts.values()].reduce((s, c) => s + c, 0);
    const listed = subsOfCore(coreCat).map((s) => [s, counts.get(s) ?? 0] as [string, number]);
    const extra = [...counts.entries()]
      .filter(([s]) => !subsOfCore(coreCat).includes(s))
      .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
      .map(([s, c]) => [s, c] as [string, number]);
    return [["All", total] as [string, number], ...listed, ...extra];
  }, [data.references, platform, coreCat]);

  // Level 4 — label counts within everything selected so far
  const labelOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of data.references) {
      if (platform !== "All" && r.platform !== platform) continue;
      if (coreCat !== "All" && r.coreCategory !== coreCat) continue;
      if (subCat !== "All" && r.subCategory !== subCat) continue;
      for (const l of r.labels ?? []) counts.set(l, (counts.get(l) ?? 0) + 1);
    }
    return SITE_LABELS.map((l) => [l, counts.get(l) ?? 0] as [string, number]);
  }, [data.references, platform, coreCat, subCat]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.references.filter((r) => {
      if (platform !== "All" && r.platform !== platform) return false;
      if (coreCat !== "All" && (r.coreCategory || OUT_OF_THE_BOX) !== coreCat) return false;
      if (subCat !== "All" && (r.subCategory || OUT_OF_THE_BOX) !== subCat) return false;
      if (labelFilter !== "All" && !(r.labels ?? []).includes(labelFilter)) return false;
      if (!needle) return true;
      return (
        r.category.toLowerCase().includes(needle) ||
        r.businessCategory.toLowerCase().includes(needle) ||
        r.websiteCategory.toLowerCase().includes(needle) ||
        (r.subCategory ?? "").toLowerCase().includes(needle) ||
        (r.labels ?? []).some((l) => l.toLowerCase().includes(needle)) ||
        r.url.toLowerCase().includes(needle)
      );
    });
  }, [data.references, platform, coreCat, subCat, labelFilter, q]);

  const pickPlatform = (p: string) => {
    setPlatform(p);
    setCoreCat("All");
    setSubCat("All");
    setLabelFilter("All");
    setShownCount(REF_PAGE);
  };
  const pickCore = (c: string) => {
    setCoreCat(c);
    setSubCat("All");
    setLabelFilter("All");
    setShownCount(REF_PAGE);
  };
  const pickSub = (s: string) => {
    setSubCat(s);
    setLabelFilter("All");
    setShownCount(REF_PAGE);
  };
  const clearAll = () => {
    setPlatform("All");
    setCoreCat("All");
    setSubCat("All");
    setLabelFilter("All");
    setQ("");
    setShownCount(REF_PAGE);
  };
  const hasFilters =
    platform !== "All" || coreCat !== "All" || subCat !== "All" || labelFilter !== "All" || q.trim() !== "";

  /** AI migration: resolve every "review" site into the new sub-categories.
   * Loops up to 4 rounds (each round ≈ 60 sites) until nothing is left. */
  const runAiMigrate = async () => {
    setMigrateBusy(true);
    try {
      let migrated = 0;
      let remaining = -1;
      let warning = "";
      for (let round = 0; round < 4; round++) {
        const res = await fetch("/api/ai/websites/migrate-core", { method: "POST" });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error ?? "AI migration failed");
        migrated += json.migrated ?? 0;
        remaining = json.remaining ?? 0;
        warning = json.warning ?? "";
        if (remaining === 0 || (json.migrated ?? 0) === 0) break;
      }
      if (migrated === 0) {
        toast({
          title: warning ? "AI could not migrate right now" : "Nothing to migrate",
          description: warning ? String(warning).slice(0, 140) : "Every website already sits in a sub-category.",
          variant: warning ? "destructive" : "default",
        });
      } else {
        toast({
          title: `${migrated} website${migrated === 1 ? "" : "s"} placed in the new taxonomy`,
          description: remaining > 0 ? `${remaining} left — click again to continue.` : "All unclear sites are resolved.",
        });
      }
      reload?.();
    } catch (e) {
      toast({
        title: "AI migration failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setMigrateBusy(false);
    }
  };

  /** CMS detection for the "Other" sites — chunked into ≤20-URL calls so every
   * request stays well inside the serverless window, with progress toasts. */
  const runDetectCms = async () => {
    const urls = otherSites.map((r) => r.url);
    if (!urls.length) {
      toast({ title: "Nothing to detect", description: "No \"Custom / Other\" websites in the library." });
      return;
    }
    setDetectBusy(true);
    let detected = 0;
    let aiDetected = 0;
    try {
      for (let i = 0; i < urls.length; i += 20) {
        const chunk = urls.slice(i, i + 20);
        setDetectProgress(`${Math.min(i + chunk.length, urls.length)}/${urls.length}`);
        const res = await fetch("/api/admin/detect-cms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls: chunk, ai: true }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error ?? "Detection failed");
        detected += json.detected ?? 0;
        aiDetected += json.aiLabeled ?? 0;
      }
      toast({
        title: `${detected} of ${urls.length} websites identified${aiDetected ? ` (AI: ${aiDetected})` : ""}`,
        description: detected
          ? `${urls.length - detected} stay in Custom / Other — click Detect again to retry those (slow or AI-capped sites).`
          : "None could be fingerprinted — they stay in Custom / Other.",
      });
      reload?.();
    } catch (e) {
      toast({
        title: "CMS detection failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setDetectBusy(false);
      setDetectProgress("");
    }
  };

  /** manual sub-category fix from the review panel (same layer as edit dialog) */
  const saveReviewFix = async (site: RefSite, sub: string) => {
    try {
      const res = await fetch("/api/websites", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: site.url, businessCategory: sub }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not update");
      toast({ title: "Sub-category saved", description: `${hostOf(site.url)} → ${sub}` });
      reload?.();
    } catch (e) {
      toast({
        title: "Update failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  const findWebsites = async () => {
    if (requirement.trim().length < 3) {
      toast({ title: "Describe your requirement first", description: "e.g. 'client needs a Shopify jewelry store website'" });
      return;
    }
    setFinding(true);
    setMatches(null);
    setWeb([]);
    try {
      const res = await fetch("/api/ai/websites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requirement }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "AI search failed");
      setMatches(json.matches ?? []);
      setWeb(json.web ?? []);
      toast({ title: "AI found references", description: `${(json.matches ?? []).length} library matches · ${(json.web ?? []).length} web suggestions` });
    } catch (e) {
      toast({
        title: "AI finder failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setFinding(false);
    }
  };

  const categorySelectItems = (value: string, onChange: (v: string) => void) => (
    <div className="space-y-1.5">
      <Label>Website Category</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {WEBSITE_CATEGORIES.map((w) => (
            <SelectItem key={w} value={w}>
              {w}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* AI finder — the product's one spotlight band, the AI language */}
      <Card className="overflow-hidden rounded-xl">
        <div className="spotlight border-b border-border px-6 py-4 text-foreground">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <Lightbulb className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-semibold">AI Reference Finder</h2>
              <p className="text-xs text-muted-foreground">
                Describe what your client needs — AI picks the best examples from your library and the web
              </p>
            </div>
          </div>
        </div>
        <CardContent className="space-y-3 pt-4">
          <Textarea
            value={requirement}
            onChange={(e) => setRequirement(e.target.value)}
            aria-label="Describe the client requirement"
            placeholder="e.g. Client runs a jewelry business on Shopify and wants a clean, elegant store…"
            rows={3}
          />
          <div className="flex items-center gap-3">
            <Button onClick={findWebsites} disabled={finding}>
              <Search className={`mr-1.5 h-4 w-4 ${finding ? "animate-spin" : ""}`} />
              {finding ? "Searching…" : "Find reference websites"}
            </Button>
            {finding && <span className="text-xs text-muted-foreground">Matching your library + searching the web…</span>}
          </div>

          {finding && (
            <div className="space-y-2 pt-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-xl" />
              ))}
            </div>
          )}

          {matches && !finding && (
            <div className="space-y-4 pt-2">
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-primary">
                  <Library className="h-4 w-4" /> From your reference library
                </p>
                {matches.length ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    {matches.map((m) => (
                      <a
                        key={m.url}
                        href={m.url}
                        target="_blank"
                        rel="noreferrer"
                        className="group rounded-xl border bg-card p-3 transition-shadow hover:shadow-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="mb-1 flex flex-wrap gap-1">
                              <Badge variant="outline" className={platformClass(m.platform)}>
                                {m.platform}
                              </Badge>
                              {m.websiteCategory && (
                                <Badge variant="outline" className={websiteCategoryClass(m.websiteCategory)}>
                                  {shortWebsiteCategory(m.websiteCategory)}
                                </Badge>
                              )}
                            </div>
                            <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">
                              {m.businessCategory || m.category}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">{hostOf(m.url)}</p>
                            {m.reason && <p className="mt-1.5 text-xs italic text-muted-foreground">{m.reason}</p>}
                          </div>
                          <ExternalLink className="h-4 w-4 shrink-0 text-foreground/25 group-hover:text-primary" />
                        </div>
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No close match in your library — check the web suggestions below.</p>
                )}
              </div>

              {web.length > 0 && (
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-primary">
                    <Globe className="h-4 w-4" /> Fresh picks from the web
                  </p>
                  <div className="space-y-2">
                    {web.map((w) => (
                      <a
                        key={w.url}
                        href={w.url}
                        target="_blank"
                        rel="noreferrer"
                        className="group flex items-start gap-2 rounded-xl border bg-card p-3 transition-shadow hover:shadow-sm"
                      >
                        <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-foreground/25 group-hover:text-primary" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">
                            {w.name || hostOf(w.url)}
                          </p>
                          {w.snippet && <p className="line-clamp-2 text-xs text-muted-foreground">{w.snippet}</p>}
                          <p className="truncate text-xs text-emerald-400">{hostOf(w.url)}</p>
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Library browser with the drill-down: CMS → Core → Sub → results */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Layers className="h-5 w-5 text-sky-400" /> Reference Library
              </CardTitle>
              <CardDescription>
                {data.references.length} example websites — pick a CMS, then a core category, then the exact
                sub-category{admin ? ", or add your own" : " · sign in as admin to add or edit websites"}
              </CardDescription>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {hasFilters && (
                <Button size="sm" variant="ghost" onClick={clearAll} className="text-muted-foreground hover:text-primary">
                  <X className="mr-1 h-4 w-4" /> Clear filters
                </Button>
              )}
              {admin && (
                <>
                  <Button
                    size="sm"
                    onClick={runAiMigrate}
                    disabled={migrateBusy}
                    variant="outline"
                    className="border-primary/40 text-primary hover:bg-primary/10 hover:text-primary"
                    title="Place every unclear website into the new sub-categories with AI"
                  >
                    <Wand2 className={`mr-1 h-4 w-4 ${migrateBusy ? "animate-spin" : ""}`} />
                    {migrateBusy ? "AI working…" : "AI place in taxonomy"}
                    {reviewSites.length > 0 && !migrateBusy && (
                      <span className="ml-1 rounded-full bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">
                        {reviewSites.length}
                      </span>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    onClick={runDetectCms}
                    disabled={detectBusy}
                    variant="outline"
                    className="border-border bg-card text-muted-foreground hover:text-primary"
                    title="Fingerprint the hidden CMS of every Custom/Other website (deterministic markers + AI labeling)"
                  >
                    <Radar className={`mr-1 h-4 w-4 ${detectBusy ? "animate-spin" : ""}`} />
                    {detectBusy ? `Detecting ${detectProgress}…` : `Detect CMS + AI (${otherSites.length})`}
                  </Button>
                  {reviewSites.length > 0 && (
                    <Button
                      size="sm"
                      onClick={() => setReviewOpen(true)}
                      variant="outline"
                      className="border-amber-400/40 text-amber-500 hover:bg-amber-400/10 hover:text-amber-400"
                    >
                      <ListChecks className="mr-1 h-4 w-4" /> Review ({reviewSites.length})
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={openImportDialog}
                    variant="outline"
                    className="border-border bg-card text-muted-foreground hover:text-primary"
                  >
                    <Upload className="mr-1 h-4 w-4" /> Import CSV
                  </Button>
                  <Button
                    size="sm"
                    onClick={openAddDialog}
                  >
                    <Plus className="mr-1 h-4 w-4" /> Add website
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* search — the fast path: works at every level, jumps straight to results */}
          <div className="relative max-w-md pt-1">
            <Search className="absolute left-2.5 top-[22px] h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setShownCount(REF_PAGE);
              }}
              aria-label="Search the reference library"
              autoComplete="off"
              placeholder="Search business, category, label or URL…"
              className="pl-8"
            />
          </div>

          {/* breadcrumb — every step back is one click, the path is shareable via the URL */}
          {hasFilters && (
            <nav aria-label="Drill-down path" className="flex flex-wrap items-center gap-1 pt-1 text-xs">
              <button
                type="button"
                onClick={clearAll}
                className="rounded-full px-2 py-1 font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                All
              </button>
              {platform !== "All" && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => pickPlatform(platform) /* already there — resets deeper levels */}
                    className="rounded-full bg-accent px-2 py-1 font-semibold text-foreground"
                    aria-current="true"
                  >
                    {platform === "Other" ? "Custom / Other" : platform}
                  </button>
                </>
              )}
              {coreCat !== "All" && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={pickCore.bind(null, coreCat)}
                    className="rounded-full bg-accent px-2 py-1 font-semibold text-foreground"
                  >
                    {shortSubCategory(coreCat)}
                  </button>
                </>
              )}
              {subCat !== "All" && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" aria-hidden="true" />
                  <span className="rounded-full bg-primary px-2 py-1 font-semibold text-primary-foreground" aria-current="page">
                    {shortSubCategory(subCat)}
                  </span>
                </>
              )}
            </nav>
          )}

          {/* Level 1 — CMS cards (visible until a core is picked; picking a CMS
              on the landing screen drills straight into its core cards) */}
          {coreCat === "All" && (
            <div className="space-y-2 pt-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                1 · CMS — pick a platform, its websites show below
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
                {platformOptions.map(([p, count]) => (
                  <NavCard
                    key={p}
                    active={platform === p}
                    dimmed={p !== "All" && count === 0}
                    onClick={() => pickPlatform(p)}
                    title={p === "All" ? "All CMS" : p === "Other" ? "Custom / Other" : p}
                    count={count}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Level 2 — core category cards (shown when a CMS is picked, AND on
              the landing screen as the industry-first entry) */}
          {(platform !== "All" || coreCat !== "All") && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                2 · Core category — {platform !== "All" ? `inside ${platform === "Other" ? "Custom / Other" : platform}` : "browse by industry"}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {coreOptions.map(([c, count]) => (
                  <NavCard
                    key={c}
                    active={coreCat === c}
                    dimmed={c !== "All" && count === 0}
                    onClick={() => pickCore(c)}
                    title={c === "All" ? `All of ${platform !== "All" ? (platform === "Other" ? "Custom / Other" : platform) : "the library"}` : c === OUT_OF_THE_BOX ? "Out of the Box" : c}
                    count={count}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Level 3 — sub-category cards (Out of the Box jumps straight to results) */}
          {coreCat !== "All" && coreCat !== OUT_OF_THE_BOX && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                3 · Sub-category — exact match inside {shortSubCategory(coreCat)}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {subOptions.map(([s, count]) => (
                  <NavCard
                    key={s}
                    active={subCat === s}
                    dimmed={s !== "All" && count === 0}
                    onClick={() => pickSub(s)}
                    title={s === "All" ? `All of ${shortSubCategory(coreCat)}` : shortSubCategory(s)}
                    count={count}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Level 4 — big-client labels */}
          <div className="space-y-2 pt-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Labels — big-client hunting
            </p>
            <div className="flex flex-wrap gap-2">
              {labelOptions.map(([l, count]) => (
                <Pill key={l} active={labelFilter === l} onClick={() => setLabelFilter(labelFilter === l ? "All" : l)}>
                  {l} ({count})
                </Pill>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="mb-2 text-xs text-muted-foreground">
            Showing <span className="font-semibold tabular-nums text-foreground">{Math.min(shownCount, filtered.length)}</span> of{" "}
            <span className="tabular-nums">{filtered.length}</span> websites
            {platform !== "All" ? ` in ${platform === "Other" ? "Custom / Other" : platform}` : ""}
            {coreCat !== "All" ? ` · ${shortSubCategory(coreCat)}` : ""}
            {subCat !== "All" ? ` · ${shortSubCategory(subCat)}` : ""}
            {labelFilter !== "All" ? ` · ${labelFilter}` : ""}
          </p>
          {filtered.length ? (
            <>
            <div className="max-h-[520px] overflow-auto rounded-md border">
              <div className="grid gap-2 p-3 md:grid-cols-2 xl:grid-cols-3">
                {filtered.slice(0, shownCount).map((r) => (
                  <div
                    key={r.url}
                    className="group relative flex items-start justify-between gap-2 rounded-lg border bg-card p-2.5 transition-colors hover:border-primary/40 hover:bg-primary/[0.05]"
                  >
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1"
                    >
                      <p className="truncate text-sm font-medium text-foreground/80">
                        {r.subCategory === OUT_OF_THE_BOX || !r.subCategory ? r.businessCategory : r.subCategory}
                        {r.custom && (
                          <span className="ml-1.5 rounded-full border border-rose-400/25 bg-rose-400/10 px-1.5 py-0.5 align-middle text-[9px] font-semibold text-rose-300">
                            added
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-muted-foreground group-hover:text-primary">{hostOf(r.url)}</p>
                      {(r.labels ?? []).length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(r.labels ?? []).map((l) => (
                            <Badge key={l} variant="outline" className={`px-1.5 py-0 text-[9px] font-semibold ${siteLabelClass(l)}`}>
                              {l}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </a>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex gap-1">
                        <Badge variant="outline" className={`text-[10px] ${platformClass(r.platform)}`}>
                          {r.platform}
                        </Badge>
                        <Badge
                          variant="outline"
                          title={`${r.subCategory ?? ""} · ${r.websiteCategory}`}
                          className={`max-w-[150px] truncate text-[10px] ${r.subCategory && r.subCategory !== OUT_OF_THE_BOX ? websiteCategoryClass(r.subCategory) : websiteCategoryClass(r.websiteCategory)}`}
                        >
                          {r.subCategory && r.subCategory !== OUT_OF_THE_BOX ? shortSubCategory(r.subCategory) : shortWebsiteCategory(r.websiteCategory)}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1">
                        {admin && (
                          <button
                            type="button"
                            onClick={() => openEditDialog(r)}
                            aria-label={`Change category and labels of ${hostOf(r.url)}`}
                            title="Change category & labels"
                            className="rounded-full border bg-card p-1.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                        {admin && r.custom && (
                          <button
                            type="button"
                            onClick={() => setDeletingSite(r)}
                            aria-label={`Remove ${hostOf(r.url)} from the library`}
                            title="Remove this website"
                            className="rounded-full border border-rose-400/30 bg-card p-1.5 text-rose-400 transition-colors hover:border-rose-400/60 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                        <span aria-hidden="true">
                          <ExternalLink className="h-3.5 w-3.5 text-foreground/25 group-hover:text-primary" />
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {filtered.length > shownCount && (
              <div className="mt-3 text-center">
                <Button variant="outline" size="sm" onClick={() => setShownCount((c) => c + REF_PAGE)}>
                  Show more ({filtered.length - shownCount} remaining)
                </Button>
              </div>
            )}
            </>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No references match your filter.</p>
          )}
        </CardContent>
      </Card>

      {/* ── Add website dialog ── */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-sky-400" /> Add a reference website
            </DialogTitle>
            <DialogDescription>
              Paste the URL — CMS, website category and business name are auto-detected, and you can fine-tune
              them before saving. Labels flag the big-client potential.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="site-url">Website URL</Label>
              <Input
                id="site-url"
                name="url"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={newUrl}
                onChange={(e) => onUrlChange(e.target.value)}
                placeholder="https://example.myshopify.com/…"
              />
            </div>
            <div className="space-y-1.5">
              <Label>CMS Category</Label>
              <Select value={newPlatform} onValueChange={setNewPlatform}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLATFORM_OPTIONS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {categorySelectItems(newWebsite, setNewWebsite)}
            <div className="space-y-1.5">
              <Label>Sub-category</Label>
              <BusinessPicker value={newBusiness} onChange={setNewBusiness} />
            </div>
            <div className="space-y-1.5">
              <Label>Labels</Label>
              <LabelChips selected={newLabels} onToggle={(l) => toggleLabel(newLabels, setNewLabels, l)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              onClick={saveWebsite}
              disabled={saving || !newUrl.trim()}
            >
              {saving ? "Saving…" : "Save to library"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Edit category & labels dialog ── */}
      <Dialog open={!!editSite} onOpenChange={(open) => !open && setEditSite(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-sky-400" /> Edit category & labels
            </DialogTitle>
            <DialogDescription className="truncate">
              {editSite ? `${editSite.platform} · ${hostOf(editSite.url)}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>CMS Category</Label>
              <Select value={editPlatform} onValueChange={setEditPlatform}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLATFORM_OPTIONS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p === "Other" ? "Other (custom / unknown)" : p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {categorySelectItems(editWebsite, setEditWebsite)}
            <div className="space-y-1.5">
              <Label>Sub-category</Label>
              <BusinessPicker value={editBusiness} onChange={setEditBusiness} />
            </div>
            <div className="space-y-1.5">
              <Label>Labels</Label>
              <LabelChips selected={editLabels} onToggle={(l) => toggleLabel(editLabels, setEditLabels, l)} />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Your fix is saved permanently — even for sheet-synced websites it survives the next sync.
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditSite(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button
              onClick={saveEdit}
              disabled={savingEdit}
            >
              {savingEdit ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Review panel: place every unresolved website by hand ── */}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-amber-400" /> Review unclear websites ({reviewSites.length})
            </DialogTitle>
            <DialogDescription>
              AI could not confidently place these in the new taxonomy. Pick the right sub-category for each —
              every fix survives sheet re-syncs.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-[55vh] space-y-2 overflow-auto pr-1">
            {reviewSites.map((s) => (
              <ReviewRow key={s.url} site={s} onPick={saveReviewFix} />
            ))}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setReviewOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── CSV import dialog ── */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-4 w-4 text-sky-400" /> Import websites from CSV
            </DialogTitle>
            <DialogDescription>
              Upload a CSV file (or paste the text) — every website is auto-categorised with CMS, website
              category and business name, exactly like the rest of the library.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5">
            {/* file picker / drop zone */}
            <label
              htmlFor="csv-file"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) setImportFile(f);
              }}
              className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-primary/30 bg-primary/[0.06] px-4 py-5 text-center transition-colors hover:border-primary/60 hover:bg-primary/10"
            >
              <FileSpreadsheet className="h-6 w-6 text-primary" />
              {importFile ? (
                <>
                  <p className="text-sm font-medium text-primary">{importFile.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(importFile.size / 1024).toFixed(1)} KB — click to choose another file
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-foreground/80">Choose a CSV file or drop it here</p>
                  <p className="text-xs text-muted-foreground">.csv / .tsv / .txt — max 2 MB, up to 3000 rows</p>
                </>
              )}
              <input
                id="csv-file"
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/plain"
                className="hidden"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <div className="relative">
              <div className="absolute inset-x-0 -top-2 text-center">
                <span className="bg-card px-2 text-[11px] text-muted-foreground">or paste CSV text</span>
              </div>
              <Textarea
                value={pasteCsv}
                onChange={(e) => {
                  setPasteCsv(e.target.value);
                  if (e.target.value) setImportFile(null);
                }}
                rows={4}
                placeholder={"url, platform, business name, labels\nhttps://example.myshopify.com, Shopify, Fashion store, Premium Website\nhttps://plumbing-pros.com, WordPress, Plumbing Services"}
                className="pt-6 font-mono text-xs"
              />
            </div>

            {/* how it works */}
            <div className="rounded-lg bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
              <p className="mb-1 font-semibold text-foreground/80">How the auto-categorisation works</p>
              <ul className="list-disc space-y-0.5 pl-4">
                <li>One column must contain the website links (headers like <code className="rounded bg-card px-1">URL</code>, <code className="rounded bg-card px-1">Website</code> or <code className="rounded bg-card px-1">Link</code> are detected automatically — even without a header it finds the link column).</li>
                <li>Optional columns: <code className="rounded bg-card px-1">platform</code>, <code className="rounded bg-card px-1">website category</code>, <code className="rounded bg-card px-1">business name</code> and <code className="rounded bg-card px-1">labels</code> (separate multiple labels with <code className="rounded bg-card px-1">|</code> or <code className="rounded bg-card px-1">,</code>).</li>
                <li>CMS is sniffed from the link (myshopify.com → Shopify, wp-content → WordPress…), and the categories come from your taxonomy rules.</li>
                <li>Duplicates (inside the file or already in the library) are skipped automatically.</li>
              </ul>
            </div>

            {/* result summary */}
            {importResult && (
              <div aria-live="polite" className="space-y-2 rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <span className="font-medium text-emerald-400">{importResult.imported} imported</span>
                  {importResult.alreadyInLibrary > 0 && (
                    <span className="text-muted-foreground">{importResult.alreadyInLibrary} already in library</span>
                  )}
                  {importResult.duplicatesInFile > 0 && (
                    <span className="text-muted-foreground">{importResult.duplicatesInFile} duplicates in file</span>
                  )}
                  {importResult.invalidCount > 0 && (
                    <span className="text-rose-400">{importResult.invalidCount} invalid rows</span>
                  )}
                  {importResult.missingUrl > 0 && (
                    <span className="text-muted-foreground">{importResult.missingUrl} rows without a link</span>
                  )}
                </div>
                {importResult.invalid.length > 0 && (
                  <div className="max-h-28 overflow-auto rounded bg-muted p-2 font-mono text-[11px] text-muted-foreground">
                    {importResult.invalid.map((r) => (
                      <p key={`${r.row}-${r.value}`} className="truncate">
                        row {r.row}: {r.value} — {r.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setImportOpen(false)} disabled={importing}>
              {importResult ? "Done" : "Cancel"}
            </Button>
            <Button
              onClick={runImport}
              disabled={importing || (!importFile && !pasteCsv.trim())}
            >
              {importing ? "Importing…" : "Import websites"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete confirmation — destructive action is never immediate ── */}
      <AlertDialog open={!!deletingSite} onOpenChange={(open) => !open && setDeletingSite(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this website?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingSite ? `${deletingSite.platform} · ${hostOf(deletingSite.url)}` : ""} will be removed from your
              library. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = deletingSite;
                setDeletingSite(null);
                if (target) void deleteWebsite(target);
              }}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Platform sales guide */}
      {data.guide.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpenCheck className="h-5 w-5 text-amber-400" /> Platform Sales Guide
            </CardTitle>
            <CardDescription>Know the platform before the pitch — benefits, limits and the winning angle</CardDescription>
          </CardHeader>
          <CardContent>
            <Accordion type="single" collapsible className="w-full">
              {data.guide.map((g) => (
                <AccordionItem key={g.platform} value={g.platform}>
                  <AccordionTrigger className="text-sm font-semibold">
                    <span className="flex items-center gap-2">
                      <Lightbulb className="h-4 w-4 text-amber-400" /> {g.platform}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-3 text-sm text-muted-foreground">
                    <p className="line-clamp-4">
                      <span className="font-medium text-foreground">What it is: </span>
                      {g.definition}
                    </p>
                    {g.benefits && (
                      <p>
                        <span className="font-medium text-emerald-400">Benefits: </span>
                        {g.benefits}
                      </p>
                    )}
                    {g.limitations && (
                      <p>
                        <span className="font-medium text-rose-400">Limitations: </span>
                        {g.limitations}
                      </p>
                    )}
                    {g.salesTip && (
                      <p className="rounded-lg border border-amber-400/15 bg-amber-400/10 p-2.5 text-amber-200/90">
                        <span className="font-semibold">Sales tip: </span>
                        {g.salesTip}
                      </p>
                    )}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
