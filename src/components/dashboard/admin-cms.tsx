"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/hooks/use-toast";
import { useAdmin } from "@/hooks/use-admin";
import type { DashboardData, InstructionItem, Quote, RefSite } from "@/lib/types";
import { BUSINESS_CATEGORIES, CORE_PLATFORMS, SITE_LABELS, WEBSITE_CATEGORIES } from "@/lib/site-taxonomy";
import { hostOf, platformClass, siteLabelClass, websiteCategoryClass } from "@/components/dashboard/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Database,
  ExternalLink,
  KeyRound,
  ListChecks,
  Loader2,
  MessageSquareText,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
} from "lucide-react";

const DEFAULT_WEBSITE_CATEGORY = "Professional Service-Based Website";
const LIB_PAGE = 60;

/* ── wire shapes ── */

interface OverrideRow {
  url: string;
  platform: string;
  websiteCategory: string;
  businessCategory: string;
  labels: string[];
  createdAt: string;
}

interface HiddenRow {
  kind: string;
  key: string;
  createdAt: string;
}

interface CmsOverview {
  counts: {
    customSites: number;
    overrides: number;
    customQuotes: number;
    customInstructions: number;
    hiddenQuotes: number;
    hiddenInstructions: number;
    messages: number;
  };
  overrides: OverrideRow[];
  hidden: HiddenRow[];
}

interface TeamMessage {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

/** parse an API response safely — crashed serverless functions answer with empty or HTML bodies */
async function apiJson<T = Record<string, unknown>>(res: Response): Promise<T & { ok?: boolean; error?: string }> {
  const text = await res.text().catch(() => "");
  if (!text.trim()) throw new Error(`Server responded with status ${res.status} and an empty body.`);
  try {
    return JSON.parse(text) as T & { ok?: boolean; error?: string };
  } catch {
    throw new Error(`Server responded with status ${res.status} and a non-JSON body.`);
  }
}

const SUB_TAB_TRIGGER =
  "gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-[color,background-color] hover:bg-white/[0.04] hover:text-foreground data-[state=active]:bg-primary/15 data-[state=active]:text-primary data-[state=active]:shadow-[inset_0_0_0_1px_rgb(251_191_36/0.4)]";

/**
 * Admin CMS — one management console for everything the dashboard contains.
 *
 *   Content    quotation templates + instruction sheets (add, EDIT, delete)
 *   Library    flat, filterable management table for all 280+ reference
 *              websites — edit, revert manual fixes, delete, CMS detection
 *   Moderation team messages in one list with moderation controls
 *   System     data health, password change, tombstone restore
 *
 * The dashboard-added rows are editable; sheet-synced rows are immutable
 * (their source of truth is the Google Sheet) — deleting them tombstones the
 * sheet copy so re-syncs never resurrect it, and the System panel can undo.
 */
export default function AdminCms({
  data,
  reload,
  syncedAt,
  source,
}: {
  data: DashboardData;
  reload: () => void | Promise<void>;
  syncedAt: string;
  source: string;
}) {
  const admin = useAdmin((s) => s.admin);
  const [section, setSection] = useState("content");
  const [ov, setOv] = useState<CmsOverview | null>(null);

  const refreshOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/cms-overview", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) setOv(json as CmsOverview);
    } catch {
      /* keep the previous overview on transient failures */
    }
  }, []);

  useEffect(() => {
    if (admin) void refreshOverview();
  }, [admin, refreshOverview]);

  /* ── shared confirm dialog — destructive actions are never immediate ── */
  const [confirmDlg, setConfirmDlg] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => Promise<void>;
  } | null>(null);

  /* ── Content: quotes ── */
  const [quoteDlg, setQuoteDlg] = useState<{ open: boolean; id: string; title: string; body: string }>({
    open: false,
    id: "",
    title: "",
    body: "",
  });
  const [quoteBusy, setQuoteBusy] = useState(false);

  const openNewQuote = () => setQuoteDlg({ open: true, id: "", title: "", body: "" });
  const openEditQuote = (q: Quote) => setQuoteDlg({ open: true, id: q.id, title: q.title, body: q.body });

  const saveQuote = async () => {
    setQuoteBusy(true);
    try {
      const editing = Boolean(quoteDlg.id);
      const res = await fetch("/api/admin/quotes", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: quoteDlg.id || undefined, title: quoteDlg.title, body: quoteDlg.body }),
      });
      const json = await apiJson(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not save the template.");
      toast({ title: editing ? "Template updated" : "Template added", description: quoteDlg.title });
      setQuoteDlg({ open: false, id: "", title: "", body: "" });
      await reload();
      void refreshOverview();
    } catch (e) {
      toast({
        title: "Save failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setQuoteBusy(false);
    }
  };

  const deleteQuoteNow = async (q: Quote) => {
    try {
      const res = await fetch(`/api/admin/quotes?id=${encodeURIComponent(q.id)}`, { method: "DELETE" });
      const json = await apiJson<{ kind?: string }>(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not delete the template.");
      toast({
        title: "Template deleted",
        description:
          json.kind === "sheet"
            ? "The sheet-synced copy stays hidden across future re-syncs — restore it from System if needed."
            : q.title,
      });
      await reload();
      void refreshOverview();
    } catch (e) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  /* ── Content: instruction items ── */
  const [itemDlg, setItemDlg] = useState<{ open: boolean; id: string; section: string; title: string; link: string; note: string }>({
    open: false,
    id: "",
    section: "",
    title: "",
    link: "",
    note: "",
  });
  const [itemBusy, setItemBusy] = useState(false);

  const openNewItem = (sectionName: string) =>
    setItemDlg({ open: true, id: "", section: sectionName, title: "", link: "", note: "" });
  const openEditItem = (sectionName: string, it: InstructionItem) =>
    setItemDlg({ open: true, id: it.id, section: sectionName, title: it.title, link: it.link, note: it.note ?? "" });

  const saveItem = async () => {
    setItemBusy(true);
    try {
      const editing = Boolean(itemDlg.id);
      const res = await fetch("/api/admin/instruction-items", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: itemDlg.id || undefined,
          section: itemDlg.section,
          title: itemDlg.title,
          link: itemDlg.link,
          note: itemDlg.note,
        }),
      });
      const json = await apiJson(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not save the item.");
      toast({
        title: editing ? "Item updated" : "Item added",
        description: `${itemDlg.section} · ${itemDlg.title}`,
      });
      setItemDlg({ open: false, id: "", section: "", title: "", link: "", note: "" });
      await reload();
      void refreshOverview();
    } catch (e) {
      toast({
        title: "Save failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setItemBusy(false);
    }
  };

  const deleteItemNow = async (it: InstructionItem) => {
    try {
      const res = await fetch(`/api/admin/instruction-items?id=${encodeURIComponent(it.id)}`, { method: "DELETE" });
      const json = await apiJson<{ kind?: string }>(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not delete the item.");
      toast({
        title: "Item deleted",
        description:
          json.kind === "sheet"
            ? "The sheet-synced copy stays hidden across future re-syncs — restore it from System if needed."
            : it.title,
      });
      await reload();
      void refreshOverview();
    } catch (e) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  /* ── Library ── */
  const [libQuery, setLibQuery] = useState("");
  const [libPlatform, setLibPlatform] = useState("all");
  const [libOnlyCustom, setLibOnlyCustom] = useState(false);
  const [libOnlyFixed, setLibOnlyFixed] = useState(false);
  const [libShown, setLibShown] = useState(LIB_PAGE);
  const [editSite, setEditSite] = useState<RefSite | null>(null);
  const [editPlatform, setEditPlatform] = useState("Other");
  const [editWebsite, setEditWebsite] = useState(DEFAULT_WEBSITE_CATEGORY);
  const [editBusiness, setEditBusiness] = useState("");
  const [editLabels, setEditLabels] = useState<string[]>([]);
  const [savingSite, setSavingSite] = useState(false);
  const [detectBusy, setDetectBusy] = useState(false);
  const [detectProgress, setDetectProgress] = useState("");

  const overrideSet = useMemo(() => new Set((ov?.overrides ?? []).map((o) => o.url)), [ov]);

  const libFiltered = useMemo(() => {
    const q = libQuery.trim().toLowerCase();
    return data.references.filter((r) => {
      if (libOnlyCustom && !r.custom) return false;
      if (libOnlyFixed && !overrideSet.has(r.url.toLowerCase())) return false;
      if (libPlatform !== "all" && (r.platform || "Other") !== libPlatform) return false;
      if (!q) return true;
      return (
        r.url.toLowerCase().includes(q) ||
        r.websiteCategory.toLowerCase().includes(q) ||
        r.businessCategory.toLowerCase().includes(q) ||
        (r.subCategory ?? "").toLowerCase().includes(q) ||
        (r.labels ?? []).some((l) => l.toLowerCase().includes(q))
      );
    });
  }, [data.references, libQuery, libPlatform, libOnlyCustom, libOnlyFixed, overrideSet]);

  const openEditSite = (site: RefSite) => {
    setEditSite(site);
    setEditPlatform(CORE_PLATFORMS.includes(site.platform) ? site.platform : "Other");
    setEditWebsite(site.websiteCategory || DEFAULT_WEBSITE_CATEGORY);
    setEditBusiness(site.businessCategory || "");
    setEditLabels(site.labels ?? []);
    setSavingSite(false);
  };

  const saveSiteEdit = async () => {
    if (!editSite) return;
    setSavingSite(true);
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
      const json = await apiJson(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not update the website.");
      toast({ title: "Website updated", description: `${hostOf(editSite.url)} → ${editWebsite}` });
      setEditSite(null);
      await reload();
      void refreshOverview();
    } catch (e) {
      toast({
        title: "Update failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSavingSite(false);
    }
  };

  const resetOverrideNow = async (site: RefSite) => {
    try {
      const res = await fetch(`/api/admin/overrides?url=${encodeURIComponent(site.url.toLowerCase())}`, {
        method: "DELETE",
      });
      const json = await apiJson<{ removed?: boolean }>(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not revert the website.");
      toast({
        title: json.removed ? "Manual fix reverted" : "Nothing to revert",
        description: json.removed
          ? `${hostOf(site.url)} is back on its sheet-synced classification.`
          : `${hostOf(site.url)} had no manual fix.`,
      });
      await reload();
      await refreshOverview();
    } catch (e) {
      toast({
        title: "Revert failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  const deleteSiteNow = async (site: RefSite) => {
    try {
      const res = await fetch(`/api/websites?id=${encodeURIComponent(site.id ?? "")}`, { method: "DELETE" });
      const json = await apiJson(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not remove the website.");
      toast({ title: "Website removed", description: `${hostOf(site.url)} is out of the library.` });
      await reload();
      void refreshOverview();
    } catch (e) {
      toast({
        title: "Remove failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  const runDetect = async () => {
    if (detectBusy) return;
    const otherUrls = data.references.filter((r) => (r.platform || "Other") === "Other").map((r) => r.url);
    if (!otherUrls.length) {
      toast({ title: "Nothing to detect", description: "Every website already has a platform." });
      return;
    }
    setDetectBusy(true);
    let detected = 0;
    let aiDetected = 0;
    try {
      for (let i = 0; i < otherUrls.length; i += 20) {
        const chunk = otherUrls.slice(i, i + 20);
        setDetectProgress(`${Math.min(i + chunk.length, otherUrls.length)}/${otherUrls.length}`);
        const res = await fetch("/api/admin/detect-cms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls: chunk, ai: true }),
        });
        const json = await apiJson<{ detected?: number; aiLabeled?: number }>(res);
        if (!res.ok || !json.ok) throw new Error(json.error ?? "Detection failed");
        detected += json.detected ?? 0;
        aiDetected += json.aiLabeled ?? 0;
      }
      toast({
        title: `${detected} of ${otherUrls.length} websites identified${aiDetected ? ` (AI: ${aiDetected})` : ""}`,
        description: detected
          ? `${otherUrls.length - detected} stay in Custom / Other — run detection again to retry slow sites.`
          : "None could be fingerprinted — they stay in Custom / Other.",
      });
      await reload();
      void refreshOverview();
    } catch (e) {
      toast({
        title: "Detection failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setDetectBusy(false);
      setDetectProgress("");
    }
  };

  /* ── Moderation ── */
  const [msgs, setMsgs] = useState<TeamMessage[] | null>(null);
  const [msgLoading, setMsgLoading] = useState(false);

  const loadMsgs = useCallback(async () => {
    setMsgLoading(true);
    try {
      const res = await fetch("/api/messages", { cache: "no-store" });
      const json = await apiJson<{ messages?: TeamMessage[] }>(res);
      if (res.ok && json.ok) setMsgs(json.messages ?? []);
      else setMsgs([]);
    } catch {
      setMsgs([]);
    } finally {
      setMsgLoading(false);
    }
  }, []);

  useEffect(() => {
    if (admin && section === "moderation") void loadMsgs();
  }, [admin, section, loadMsgs]);

  const deleteMsgNow = async (m: TeamMessage) => {
    try {
      const res = await fetch(`/api/admin/messages?id=${encodeURIComponent(m.id)}`, { method: "DELETE" });
      const json = await apiJson(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not delete the message.");
      setMsgs((prev) => (prev ? prev.filter((x) => x.id !== m.id) : prev));
      toast({ title: "Message removed", description: `From ${m.author}.` });
      void refreshOverview();
    } catch (e) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    }
  };

  /* ── System ── */
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [restoringKey, setRestoringKey] = useState("");

  const changePassword = async () => {
    if (pwNew.length < 8) {
      toast({ title: "Too short", description: "New password must be at least 8 characters.", variant: "destructive" });
      return;
    }
    if (pwNew !== pwConfirm) {
      toast({ title: "Mismatch", description: "New passwords do not match.", variant: "destructive" });
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: pwCurrent, newPassword: pwNew }),
      });
      const json = await apiJson(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not change the password.");
      toast({
        title: "Password updated",
        description: "Other devices were signed out — this browser stays signed in.",
      });
      setPwCurrent("");
      setPwNew("");
      setPwConfirm("");
    } catch (e) {
      toast({
        title: "Change failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setPwBusy(false);
    }
  };

  const restoreNow = async (row: HiddenRow) => {
    setRestoringKey(row.key);
    try {
      const res = await fetch("/api/admin/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: row.key }),
      });
      const json = await apiJson<{ restored?: boolean }>(res);
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not restore the item.");
      toast({ title: "Item restored", description: "It will reappear with the next sheet sync." });
      await reload();
      await refreshOverview();
    } catch (e) {
      toast({
        title: "Restore failed",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setRestoringKey("");
    }
  };

  /* ── render ── */

  if (!admin) {
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader>
          <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <CardTitle>Admin CMS</CardTitle>
          <CardDescription>
            Sign in with the Admin button in the header — content, the reference library, moderation and system
            settings unlock in one place.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const counts = ov?.counts;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
            <Settings2 className="h-5 w-5 text-amber-400" aria-hidden="true" />
            Admin CMS
          </h2>
          <p className="text-sm text-muted-foreground">
            Everything the sheet brings in plus everything the team adds — managed from one place.
          </p>
        </div>
        <Badge variant="outline" className="border-primary/40 bg-primary/15 text-primary">
          <ShieldCheck className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          Admin mode
        </Badge>
      </div>

      <Tabs value={section} onValueChange={setSection}>
        <TabsList className="h-auto w-max gap-1 rounded-xl border bg-card p-1 shadow-none">
          {[
            { v: "content", icon: ListChecks, label: "Content" },
            { v: "library", icon: Database, label: "Library" },
            { v: "moderation", icon: MessageSquareText, label: "Moderation" },
            { v: "system", icon: KeyRound, label: "System" },
          ].map((t) => (
            <TabsTrigger key={t.v} value={t.v} aria-label={`Admin CMS — ${t.label}`} className={SUB_TAB_TRIGGER}>
              <t.icon className="h-4 w-4" aria-hidden="true" />
              <span>{t.label}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        {/* ── Content ── */}
        <TabsContent value="content" className="mt-4 space-y-5">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between space-y-0">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ListChecks className="h-4 w-4 text-amber-400" aria-hidden="true" /> Quotation templates
                </CardTitle>
                <CardDescription>
                  {data.quotes.length} template{data.quotes.length === 1 ? "" : "s"} · sheet-synced ones are read-only,
                  dashboard ones are editable
                </CardDescription>
              </div>
              <Button size="sm" onClick={openNewQuote}>
                <Plus className="mr-1 h-4 w-4" aria-hidden="true" /> New template
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.quotes.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No quotation templates yet.</p>
              ) : (
                data.quotes.map((q) => (
                  <div key={q.id} className="flex items-start gap-3 rounded-lg border bg-card p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="min-w-0 truncate text-sm font-medium text-foreground">{q.title}</p>
                        <Badge
                          variant="outline"
                          className={`shrink-0 text-[10px] ${q.custom ? "border-primary/40 bg-primary/15 text-primary" : "text-muted-foreground"}`}
                        >
                          {q.custom ? "Dashboard" : "Sheet"}
                        </Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{q.body}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 pt-0.5">
                      {q.custom && (
                        <button
                          type="button"
                          onClick={() => openEditQuote(q)}
                          aria-label={`Edit ${q.title}`}
                          title="Edit template"
                          className="rounded-full border bg-card p-1.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDlg({
                            title: "Delete this template?",
                            description: q.custom
                              ? `${q.title} — this dashboard template is removed permanently.`
                              : `${q.title} — the sheet-synced copy is hidden, and you can restore it from System.`,
                            confirmLabel: "Delete",
                            run: () => deleteQuoteNow(q),
                          })
                        }
                        aria-label={`Delete ${q.title}`}
                        title="Delete template"
                        className="rounded-full border border-rose-400/30 bg-card p-1.5 text-rose-400 transition-colors hover:border-rose-400/60 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-start justify-between space-y-0">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ListChecks className="h-4 w-4 text-amber-400" aria-hidden="true" /> Instruction sheets
                </CardTitle>
                <CardDescription>
                  {data.instructions.length} sheet{data.instructions.length === 1 ? "" : "s"} · rename an item&apos;s
                  sheet to move it; sheet-synced items are read-only
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => openNewItem("")}>
                <Plus className="mr-1 h-4 w-4" aria-hidden="true" /> New item
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.instructions.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No instruction sheets yet.</p>
              ) : (
                data.instructions.map((sec) => (
                  <div key={sec.section} className="rounded-xl border bg-card p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{sec.section}</p>
                        <p className="text-xs text-muted-foreground">
                          {sec.items.length} item{sec.items.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => openNewItem(sec.section)}>
                        <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add item
                      </Button>
                    </div>
                    <div className="space-y-1.5">
                      {sec.items.map((it) => (
                        <div key={it.id} className="flex items-center gap-2 rounded-lg bg-muted/40 px-2.5 py-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p className="min-w-0 truncate text-sm text-foreground">{it.title}</p>
                              {it.custom && (
                                <Badge
                                  variant="outline"
                                  className="shrink-0 border-primary/40 bg-primary/15 text-[10px] text-primary"
                                >
                                  Dashboard
                                </Badge>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                              {it.link && (
                                <a
                                  href={it.link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex max-w-[240px] items-center gap-0.5 truncate hover:text-primary"
                                >
                                  {hostOf(it.link) || it.link}
                                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                </a>
                              )}
                              {it.note && <span className="max-w-[220px] truncate">— {it.note}</span>}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {it.custom && (
                              <button
                                type="button"
                                onClick={() => openEditItem(sec.section, it)}
                                aria-label={`Edit ${it.title}`}
                                title="Edit item"
                                className="rounded-full border bg-card p-1.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDlg({
                                  title: "Delete this item?",
                                  description: it.custom
                                    ? `${it.title} — this dashboard item is removed permanently.`
                                    : `${it.title} — the sheet-synced copy is hidden, and you can restore it from System.`,
                                  confirmLabel: "Delete",
                                  run: () => deleteItemNow(it),
                                })
                              }
                              aria-label={`Delete ${it.title}`}
                              title="Delete item"
                              className="rounded-full border border-rose-400/30 bg-card p-1.5 text-rose-400 transition-colors hover:border-rose-400/60 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Library ── */}
        <TabsContent value="library" className="mt-4">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between space-y-0">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Database className="h-4 w-4 text-amber-400" aria-hidden="true" /> Reference library
                </CardTitle>
                <CardDescription>
                  Flat management view of every website — edits and manual fixes survive sheet re-syncs
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={runDetect} disabled={detectBusy}>
                {detectBusy && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}
                {detectBusy ? `Detecting ${detectProgress}…` : "Detect CMS"}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    value={libQuery}
                    onChange={(e) => {
                      setLibQuery(e.target.value);
                      setLibShown(LIB_PAGE);
                    }}
                    placeholder="Search URL, category, sub-category, label…"
                    className="pl-8"
                    aria-label="Search the reference library"
                  />
                </div>
                <Select
                  value={libPlatform}
                  onValueChange={(v) => {
                    setLibPlatform(v);
                    setLibShown(LIB_PAGE);
                  }}
                >
                  <SelectTrigger className="w-full lg:w-44" aria-label="Filter by platform">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All platforms</SelectItem>
                    {CORE_PLATFORMS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Checkbox
                      checked={libOnlyCustom}
                      onCheckedChange={(v) => setLibOnlyCustom(v === true)}
                      aria-label="Show dashboard-added websites only"
                    />
                    Dashboard only
                  </label>
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Checkbox
                      checked={libOnlyFixed}
                      onCheckedChange={(v) => setLibOnlyFixed(v === true)}
                      aria-label="Show manually fixed websites only"
                    />
                    Manual fixes
                  </label>
                </div>
              </div>

              <p aria-live="polite" className="text-xs text-muted-foreground">
                {libFiltered.length} of {data.references.length} websites · {overrideSet.size} manual fix
                {overrideSet.size === 1 ? "" : "es"} active
                {detectBusy ? ` · detecting ${detectProgress}` : ""}
              </p>

              {libFiltered.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No websites match your filters.</p>
              ) : (
                <div className="space-y-1.5">
                  {libFiltered.slice(0, libShown).map((r) => {
                    const fixed = overrideSet.has(r.url.toLowerCase());
                    return (
                      <div key={r.url} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground" title={r.url}>
                            {hostOf(r.url)}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={`max-w-[110px] truncate text-[10px] ${platformClass(r.platform)}`}
                            >
                              {r.platform || "Other"}
                            </Badge>
                            <Badge
                              variant="outline"
                              className={`max-w-[180px] truncate text-[10px] ${websiteCategoryClass(r.websiteCategory)}`}
                            >
                              {r.websiteCategory || "—"}
                            </Badge>
                            <Badge
                              variant="outline"
                              className="max-w-[200px] truncate text-[10px] text-muted-foreground"
                              title={r.businessCategory}
                            >
                              {r.businessCategory || "—"}
                            </Badge>
                            {(r.labels ?? []).map((l) => (
                              <Badge key={l} variant="outline" className={`text-[10px] ${siteLabelClass(l)}`}>
                                {l}
                              </Badge>
                            ))}
                            {r.custom && (
                              <Badge
                                variant="outline"
                                className="border-primary/40 bg-primary/15 text-[10px] text-primary"
                              >
                                Dashboard
                              </Badge>
                            )}
                            {fixed && (
                              <Badge
                                variant="outline"
                                className="border-amber-400/40 bg-amber-400/10 text-[10px] text-amber-300"
                              >
                                Manual fix
                              </Badge>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditSite(r)}
                            aria-label={`Edit ${hostOf(r.url)}`}
                            title="Edit categories & labels"
                            className="rounded-full border bg-card p-1.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          {fixed && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDlg({
                                  title: "Revert this manual fix?",
                                  description: `${hostOf(r.url)} goes back to its sheet-synced classification.`,
                                  confirmLabel: "Revert",
                                  run: () => resetOverrideNow(r),
                                })
                              }
                              aria-label={`Revert manual fix for ${hostOf(r.url)}`}
                              title="Revert to sheet classification"
                              className="rounded-full border bg-card p-1.5 text-amber-300 transition-colors hover:border-amber-400/60 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {r.custom && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDlg({
                                  title: "Remove this website?",
                                  description: `${r.platform} · ${hostOf(r.url)} — removed from the library permanently.`,
                                  confirmLabel: "Remove",
                                  run: () => deleteSiteNow(r),
                                })
                              }
                              aria-label={`Remove ${hostOf(r.url)}`}
                              title="Remove this website"
                              className="rounded-full border border-rose-400/30 bg-card p-1.5 text-rose-400 transition-colors hover:border-rose-400/60 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {libFiltered.length > libShown && (
                    <div className="pt-2 text-center">
                      <Button variant="outline" size="sm" onClick={() => setLibShown((c) => c + LIB_PAGE)}>
                        Show more ({libFiltered.length - libShown} remaining)
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Moderation ── */}
        <TabsContent value="moderation" className="mt-4">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between space-y-0">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2 text-base">
                  <MessageSquareText className="h-4 w-4 text-amber-400" aria-hidden="true" /> Team messages
                </CardTitle>
                <CardDescription>
                  Latest 100 messages — removing one is permanent for everyone
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={loadMsgs} disabled={msgLoading}>
                {msgLoading && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}
                Refresh
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {msgs === null ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {msgLoading ? "Loading messages…" : "No messages loaded yet."}
                </p>
              ) : msgs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No team messages yet.</p>
              ) : (
                msgs.map((m) => (
                  <div key={m.id} className="flex items-start gap-3 rounded-lg border bg-card p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-foreground">{m.author}</p>
                        <span className="text-[11px] text-muted-foreground">
                          {new Date(m.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{m.content}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDlg({
                          title: "Remove this message?",
                          description: `${m.author}: "${m.content.slice(0, 120)}${m.content.length > 120 ? "…" : ""}" — removed for everyone, permanently.`,
                          confirmLabel: "Remove",
                          run: () => deleteMsgNow(m),
                        })
                      }
                      aria-label={`Remove message from ${m.author}`}
                      title="Remove message"
                      className="rounded-full border border-rose-400/30 bg-card p-1.5 text-rose-400 transition-colors hover:border-rose-400/60 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── System ── */}
        <TabsContent value="system" className="mt-4 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="h-4 w-4 text-amber-400" aria-hidden="true" /> Data health
              </CardTitle>
              <CardDescription>
                {syncedAt ? `Sheet sync: ${new Date(syncedAt).toLocaleString()}` : "Sheet sync pending"}
                {source ? ` · source: ${source}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[
                  { label: "Websites in library", value: data.references.length },
                  { label: "Dashboard-added sites", value: counts?.customSites },
                  { label: "Manual category fixes", value: counts?.overrides },
                  { label: "Team messages", value: counts?.messages },
                  { label: "Dashboard quotes", value: counts?.customQuotes },
                  { label: "Dashboard instruction items", value: counts?.customInstructions },
                  { label: "Hidden sheet quotes", value: counts?.hiddenQuotes },
                  { label: "Hidden sheet instructions", value: counts?.hiddenInstructions },
                ].map((t) => (
                  <div key={t.label} className="rounded-xl border bg-card p-3">
                    <p className="text-2xl font-semibold tracking-tight text-foreground">
                      {t.value === undefined ? "—" : t.value}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t.label}</p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4 text-amber-400" aria-hidden="true" /> Change admin password
              </CardTitle>
              <CardDescription>
                Other devices are signed out when the password changes — this browser stays signed in.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pw-current">Current password</Label>
                  <Input
                    id="pw-current"
                    type="password"
                    autoComplete="current-password"
                    value={pwCurrent}
                    onChange={(e) => setPwCurrent(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pw-new">New password</Label>
                  <Input
                    id="pw-new"
                    type="password"
                    autoComplete="new-password"
                    value={pwNew}
                    onChange={(e) => setPwNew(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pw-confirm">Confirm new password</Label>
                  <Input
                    id="pw-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={pwConfirm}
                    onChange={(e) => setPwConfirm(e.target.value)}
                  />
                </div>
              </div>
              <Button
                className="mt-4"
                onClick={changePassword}
                disabled={pwBusy || !pwCurrent.trim() || !pwNew.trim() || !pwConfirm.trim()}
              >
                {pwBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
                Update password
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <RotateCcw className="h-4 w-4 text-amber-400" aria-hidden="true" /> Hidden sheet items
              </CardTitle>
              <CardDescription>
                Sheet-synced quotes and instructions deleted from the dashboard stay hidden across re-syncs —
                restore one here to bring it back.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {!ov || ov.hidden.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  Nothing is hidden — deleted sheet items appear here so a re-sync never surprises you.
                </p>
              ) : (
                ov.hidden.map((row) => (
                  <div
                    key={`${row.kind}:${row.key}`}
                    className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2"
                  >
                    <Badge
                      variant="outline"
                      className={`shrink-0 text-[10px] ${row.kind === "quote" ? "border-amber-400/40 bg-amber-400/10 text-amber-300" : "border-cyan-400/40 bg-cyan-400/10 text-cyan-300"}`}
                    >
                      {row.kind === "quote" ? "Quote" : "Instruction"}
                    </Badge>
                    <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={row.key}>
                      {row.key}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => restoreNow(row)}
                      disabled={restoringKey === row.key}
                    >
                      {restoringKey === row.key && (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      )}
                      Restore
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ── Quote dialog (add / edit) ── */}
      <Dialog
        open={quoteDlg.open}
        onOpenChange={(o) => {
          if (!o) setQuoteDlg({ open: false, id: "", title: "", body: "" });
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{quoteDlg.id ? "Edit quotation template" : "New quotation template"}</DialogTitle>
            <DialogDescription>
              {quoteDlg.id
                ? "Only dashboard-added templates can be edited — sheet-synced ones come from your Google Sheet."
                : "The template is stored in the dashboard and merged with your sheet templates."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="quote-title">Title</Label>
              <Input
                id="quote-title"
                value={quoteDlg.title}
                onChange={(e) => setQuoteDlg((d) => ({ ...d, title: e.target.value }))}
                maxLength={160}
                aria-label="Template title"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quote-body">Template body</Label>
              <Textarea
                id="quote-body"
                rows={7}
                value={quoteDlg.body}
                onChange={(e) => setQuoteDlg((d) => ({ ...d, body: e.target.value }))}
                aria-label="Template body"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setQuoteDlg({ open: false, id: "", title: "", body: "" })}>
              Cancel
            </Button>
            <Button onClick={saveQuote} disabled={quoteBusy || !quoteDlg.title.trim() || !quoteDlg.body.trim()}>
              {quoteBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              {quoteDlg.id ? "Save changes" : "Add template"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Instruction item dialog (add / edit) ── */}
      <Dialog
        open={itemDlg.open}
        onOpenChange={(o) => {
          if (!o) setItemDlg({ open: false, id: "", section: "", title: "", link: "", note: "" });
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{itemDlg.id ? "Edit instruction item" : "New instruction item"}</DialogTitle>
            <DialogDescription>
              {itemDlg.id
                ? "Changing the sheet name moves the item — only dashboard-added items are editable."
                : "Pick an existing sheet name or type a new one to create a sheet."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="item-section">Sheet name</Label>
              <Input
                id="item-section"
                value={itemDlg.section}
                onChange={(e) => setItemDlg((d) => ({ ...d, section: e.target.value }))}
                maxLength={120}
                list="cms-section-names"
                aria-label="Sheet name"
              />
              <datalist id="cms-section-names">
                {data.instructions.map((s) => (
                  <option key={s.section} value={s.section} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="item-title">Document title</Label>
              <Input
                id="item-title"
                value={itemDlg.title}
                onChange={(e) => setItemDlg((d) => ({ ...d, title: e.target.value }))}
                maxLength={200}
                aria-label="Document title"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="item-link">Link (optional)</Label>
              <Input
                id="item-link"
                type="url"
                placeholder="https://docs.google.com/…"
                value={itemDlg.link}
                onChange={(e) => setItemDlg((d) => ({ ...d, link: e.target.value }))}
                maxLength={600}
                aria-label="Document link"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="item-note">Note (optional)</Label>
              <Input
                id="item-note"
                value={itemDlg.note}
                onChange={(e) => setItemDlg((d) => ({ ...d, note: e.target.value }))}
                maxLength={300}
                aria-label="Item note"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setItemDlg({ open: false, id: "", section: "", title: "", link: "", note: "" })}>
              Cancel
            </Button>
            <Button
              onClick={saveItem}
              disabled={itemBusy || !itemDlg.section.trim() || !itemDlg.title.trim()}
            >
              {itemBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              {itemDlg.id ? "Save changes" : "Add item"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Website edit dialog ── */}
      <Dialog open={!!editSite} onOpenChange={(o) => !o && setEditSite(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit website</DialogTitle>
            <DialogDescription>
              {editSite ? hostOf(editSite.url) : ""} — the fix survives every sheet re-sync. Revert it from the
              library row when needed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="site-platform">CMS platform</Label>
              <Select value={editPlatform} onValueChange={setEditPlatform}>
                <SelectTrigger id="site-platform" aria-label="CMS platform">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CORE_PLATFORMS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="site-website">Website category</Label>
              <Select value={editWebsite} onValueChange={setEditWebsite}>
                <SelectTrigger id="site-website" aria-label="Website category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {WEBSITE_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="site-business">Business name category</Label>
              <Input
                id="site-business"
                value={editBusiness}
                onChange={(e) => setEditBusiness(e.target.value)}
                maxLength={120}
                list="cms-business-cats"
                aria-label="Business name category"
              />
              <datalist id="cms-business-cats">
                {BUSINESS_CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label>Big-client labels</Label>
              {SITE_LABELS.map((l) => (
                <label key={l} className="flex items-center gap-2 text-sm text-foreground">
                  <Checkbox
                    checked={editLabels.includes(l)}
                    onCheckedChange={(v) =>
                      setEditLabels((prev) => (v === true ? [...prev, l] : prev.filter((x) => x !== l)))
                    }
                    aria-label={`Label ${l}`}
                  />
                  {l}
                </label>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditSite(null)}>
              Cancel
            </Button>
            <Button onClick={saveSiteEdit} disabled={savingSite}>
              {savingSite && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Confirm dialog — one for every destructive action ── */}
      <AlertDialog open={!!confirmDlg} onOpenChange={(open) => !open && setConfirmDlg(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmDlg?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirmDlg?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const c = confirmDlg;
                setConfirmDlg(null);
                if (c) void c.run();
              }}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {confirmDlg?.confirmLabel ?? "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
