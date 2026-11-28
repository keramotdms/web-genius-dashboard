"use client";

import { useMemo, useState } from "react";
import { toast } from "@/hooks/use-toast";
import { useAdmin } from "@/hooks/use-admin";
import type { DashboardData } from "@/lib/types";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Copy, FileText, Loader2, Plus, Search, Trash2 } from "lucide-react";

export default function Quotes({ data, reload }: { data: DashboardData; reload?: () => void }) {
  const [q, setQ] = useState("");

  // ── admin state ──
  const admin = useAdmin((s) => s.admin);
  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const filtered = useMemo(() => {
    const list = data.quotes;
    if (!q.trim()) return list;
    const needle = q.toLowerCase();
    return list.filter((t) => t.title.toLowerCase().includes(needle) || t.body.toLowerCase().includes(needle));
  }, [data.quotes, q]);

  const copy = async (text: string, title: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Copied!", description: `${title} copied to clipboard.` });
    } catch {
      toast({ title: "Copy failed", description: "Your browser blocked clipboard access.", variant: "destructive" });
    }
  };

  const saveTemplate = async () => {
    if (!title.trim() || !body.trim()) {
      toast({ title: "Missing fields", description: "Give the template a title and a body.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), body: body.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not save the template.");
      setAddOpen(false);
      setTitle("");
      setBody("");
      toast({ title: "Template saved", description: "It is now available to the whole team." });
      reload?.();
    } catch (e) {
      toast({ title: "Save failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/admin/quotes?id=${encodeURIComponent(deleting)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not delete the template.");
      toast({ title: "Template deleted", description: "It no longer appears in the Quotations tab." });
      setDeleting(null);
      reload?.();
    } catch (e) {
      toast({ title: "Delete failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold">Quotation Templates</h2>
          <p className="text-sm text-muted-foreground">
            {data.quotes.length} templates ready to copy — paste into the client chat
            {admin ? "" : " · sign in as admin to add or remove templates"}
          </p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search quotation templates"
              autoComplete="off"
              placeholder="Search templates…"
              className="pl-8"
            />
          </div>
          {admin && (
            <Button size="sm" onClick={() => setAddOpen(true)} className="shrink-0">
              <Plus className="mr-1 h-4 w-4" /> Add template
            </Button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card className="rounded-xl">
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <FileText className="h-10 w-10 text-foreground/20" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              {data.quotes.length ? "No template matches your search." : "No quotation templates yet — the sheet is empty."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((t) => (
            <Card
              key={t.id}
              className="lift group flex flex-col overflow-hidden rounded-xl"
            >
              <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                <CardTitle className="text-sm font-semibold leading-snug">{t.title}</CardTitle>
                {admin && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete template ${t.title}`}
                    onClick={() => setDeleting(t.id)}
                    className="h-7 w-7 shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </CardHeader>
              <CardContent className="flex-1 pb-2">
                {/* native overflow container — reliable clipping for long quotes */}
                <div className="h-64 overflow-auto rounded-md bg-muted p-3">
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/80">{t.body}</p>
                </div>
              </CardContent>
              <CardFooter className="flex items-center justify-between gap-2 pt-2">
                <span className="text-xs text-muted-foreground">{t.body.length} chars{t.custom ? " · dashboard" : " · sheet"}</span>
                <Button size="sm" onClick={() => copy(t.body, t.title)}>
                  <Copy className="mr-1 h-3.5 w-3.5" /> Copy
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {/* add template dialog */}
      <Dialog
        open={addOpen}
        onOpenChange={(o) => {
          setAddOpen(o);
          if (!o) {
            setTitle("");
            setBody("");
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New quotation template</DialogTitle>
            <DialogDescription>
              Saved for the whole team — anyone can copy it from this tab.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="quote-title">Title</Label>
              <Input
                id="quote-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoComplete="off"
                aria-label="Template title"
                placeholder="e.g. Shopify Standard Package"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quote-body">Template body</Label>
              <Textarea
                id="quote-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={10}
                aria-label="Template body"
                placeholder="Hi! Here is our quotation for…" className="min-h-[160px]"
              />
              <p className="text-xs text-muted-foreground">{body.length}/8000 characters</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={saveTemplate} disabled={saving || !title.trim() || !body.trim()}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              Save template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* delete confirmation */}
      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this quotation template?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && data.quotes.find((t) => t.id === deleting)?.custom
                ? "This dashboard-added template will be permanently removed."
                : "This template comes from your Google Sheet — it will be hidden permanently, even after sheet re-syncs."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
              disabled={deleteBusy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
