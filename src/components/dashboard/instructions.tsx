"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/hooks/use-toast";
import { useAdmin } from "@/hooks/use-admin";
import type { DashboardData } from "@/lib/types";
import { timeAgo } from "@/components/dashboard/shared";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  BookOpen,
  ExternalLink,
  Loader2,
  MessageSquareText,
  Plus,
  Send,
  StickyNote,
  Trash2,
  User,
} from "lucide-react";

interface Msg {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

interface ItemFormState {
  section: string;
  title: string;
  link: string;
  note: string;
}

const EMPTY_ITEM: ItemFormState = { section: "", title: "", link: "", note: "" };

export default function Instructions({ data, reload }: { data: DashboardData; reload?: () => void }) {
  const admin = useAdmin((s) => s.admin);
  const totalItems = data.instructions.reduce((s, sec) => s + sec.items.length, 0);

  // ── admin dialogs ──
  const [itemForm, setItemForm] = useState<ItemFormState | null>(null); // null = closed; EMPTY_ITEM.section = new sheet
  const [savingItem, setSavingItem] = useState(false);
  const [deletingItem, setDeletingItem] = useState<string | null>(null);
  const [deletingSection, setDeletingSection] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const saveItem = async () => {
    if (!itemForm) return;
    if (!itemForm.title.trim()) {
      toast({ title: "Title needed", description: "Give the document a title.", variant: "destructive" });
      return;
    }
    if (itemForm.link.trim() && !/^https?:\/\//i.test(itemForm.link.trim())) {
      toast({ title: "Invalid link", description: "The link must start with http:// or https:// — or leave it empty.", variant: "destructive" });
      return;
    }
    setSavingItem(true);
    try {
      const res = await fetch("/api/admin/instruction-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section: itemForm.section.trim(),
          title: itemForm.title.trim(),
          link: itemForm.link.trim(),
          note: itemForm.note.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not save the item.");
      setItemForm(null);
      toast({
        title: "Saved",
        description: data.instructions.some((s) => s.section === itemForm.section)
          ? `Added to “${itemForm.section}”.`
          : `New sheet “${itemForm.section}” created.`,
      });
      reload?.();
    } catch (e) {
      toast({ title: "Save failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setSavingItem(false);
    }
  };

  const confirmDeleteItem = async () => {
    if (!deletingItem) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/admin/instruction-items?id=${encodeURIComponent(deletingItem)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not delete the item.");
      toast({ title: "Document removed", description: "It no longer appears in this sheet." });
      setDeletingItem(null);
      reload?.();
    } catch (e) {
      toast({ title: "Delete failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setDeleteBusy(false);
    }
  };

  const confirmDeleteSection = async () => {
    if (!deletingSection) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/admin/instruction-sections?section=${encodeURIComponent(deletingSection)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not delete the sheet.");
      toast({ title: "Sheet deleted", description: `“${deletingSection}” and all of its documents are gone.` });
      setDeletingSection(null);
      reload?.();
    } catch (e) {
      toast({ title: "Delete failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      {/* Instructions */}
      <Card className="lg:col-span-3">
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpen className="h-5 w-5 text-primary" aria-hidden="true" /> Instruction Sheets
            </CardTitle>
            <CardDescription>
              {data.instructions.length} sections · {totalItems} how-to documents to send clients when requesting platform
              access
            </CardDescription>
          </div>
          {admin && (
            <Button size="sm" onClick={() => setItemForm({ ...EMPTY_ITEM })} className="shrink-0">
              <Plus className="mr-1 h-4 w-4" /> Add sheet
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {data.instructions.length ? (
            <Accordion
              type="multiple"
              defaultValue={data.instructions.slice(0, 1).map((s) => s.section)}
              className="w-full"
            >
              {data.instructions.map((sec) => (
                <AccordionItem key={sec.section} value={sec.section}>
                  {/* trigger + admin controls sit side by side (buttons can't nest inside the trigger) */}
                  <div className="flex items-center">
                    <AccordionTrigger className="min-w-0 flex-1 text-sm font-semibold">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{sec.section}</span>
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">
                          {sec.items.length}
                        </Badge>
                      </span>
                    </AccordionTrigger>
                    {admin && (
                      <div className="flex shrink-0 items-center gap-1 pr-2">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Add document to ${sec.section}`}
                          title="Add document to this sheet"
                          onClick={() => setItemForm({ ...EMPTY_ITEM, section: sec.section })}
                          className="h-7 w-7 text-muted-foreground hover:text-primary"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete sheet ${sec.section}`}
                          title="Delete this sheet"
                          onClick={() => setDeletingSection(sec.section)}
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                  <AccordionContent>
                    <div className="space-y-2">
                      {sec.items.map((item) => (
                        <div
                          key={item.id}
                          className="group/item flex items-start gap-2 rounded-lg border bg-card p-2.5 transition-colors hover:border-teal-400/50 hover:bg-teal-400/[0.06]"
                        >
                          <a
                            href={item.link || undefined}
                            target={item.link ? "_blank" : undefined}
                            rel="noreferrer"
                            className="flex min-w-0 flex-1 items-start gap-2"
                          >
                            {item.link ? (
                              <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-foreground/25 group-hover/item:text-teal-300" />
                            ) : (
                              <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-foreground/25" />
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-medium leading-snug text-foreground group-hover/item:text-teal-300">
                                {item.title}
                              </p>
                              {item.note && <p className="mt-0.5 text-xs italic text-amber-300/90">{item.note}</p>}
                            </div>
                          </a>
                          {admin && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Delete ${item.title}`}
                              onClick={() => setDeletingItem(item.id)}
                              className="h-6 w-6 shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover/item:opacity-100"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          ) : (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <p className="text-sm text-muted-foreground">
                No instruction sheets yet — the sheet is empty
                {admin ? ". Use “Add sheet” to create the first one." : "."}
              </p>
              {admin && (
                <Button size="sm" onClick={() => setItemForm({ ...EMPTY_ITEM })}>
                  <Plus className="mr-1 h-4 w-4" /> Add sheet
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Messages */}
      <MessagesBoard />

      {/* add sheet / add document dialog */}
      <Dialog
        open={!!itemForm}
        onOpenChange={(o) => !o && setItemForm(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {itemForm?.section ? `Add document to “${itemForm.section}”` : "New instruction sheet"}
            </DialogTitle>
            <DialogDescription>
              {itemForm?.section
                ? "Clients see this document inside the sheet when you request platform access."
                : "A sheet groups related how-to documents. Add the first document now."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {!itemForm?.section && (
              <div className="space-y-1.5">
                <Label htmlFor="sheet-section">Sheet name</Label>
                <Input
                  id="sheet-section"
                  value={itemForm?.section ?? ""}
                  onChange={(e) => setItemForm((f) => (f ? { ...f, section: e.target.value } : f))}
                  autoComplete="off"
                  aria-label="Sheet name"
                  placeholder="e.g. Shopify Access Requests"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="doc-title">Document title</Label>
              <Input
                id="doc-title"
                value={itemForm?.title ?? ""}
                onChange={(e) => setItemForm((f) => (f ? { ...f, title: e.target.value } : f))}
                autoComplete="off"
                aria-label="Document title"
                placeholder="e.g. How to grant Shopify staff access"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="doc-link">Link (optional)</Label>
              <Input
                id="doc-link"
                value={itemForm?.link ?? ""}
                onChange={(e) => setItemForm((f) => (f ? { ...f, link: e.target.value } : f))}
                autoComplete="off"
                type="url"
                aria-label="Document link"
                placeholder="https://docs.google.com/…"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="doc-note">Note (optional)</Label>
              <Textarea
                id="doc-note"
                value={itemForm?.note ?? ""}
                onChange={(e) => setItemForm((f) => (f ? { ...f, note: e.target.value } : f))}
                rows={3}
                aria-label="Document note"
                placeholder="Short reminder shown under the title…"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setItemForm(null)} disabled={savingItem}>
              Cancel
            </Button>
            <Button
              onClick={saveItem}
              disabled={savingItem || !itemForm?.title.trim() || !itemForm?.section.trim()}
            >
              {savingItem && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* delete document confirmation */}
      <AlertDialog open={!!deletingItem} onOpenChange={(o) => !o && setDeletingItem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this document?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingItem?.startsWith("sheet:")
                ? "This document comes from your Google Sheet — it will be hidden permanently, even after sheet re-syncs."
                : "This dashboard-added document will be permanently removed."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDeleteItem();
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

      {/* delete sheet confirmation */}
      <AlertDialog open={!!deletingSection} onOpenChange={(o) => !o && setDeletingSection(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the whole sheet?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingSection && data.instructions.find((s) => s.section === deletingSection)?.items.some((i) => !i.custom)
                ? `“${deletingSection}” and every document inside it will disappear — sheet-synced documents are hidden permanently, even after sheet re-syncs.`
                : `“${deletingSection ?? ""}” and every document inside it will be permanently removed.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDeleteSection();
              }}
              disabled={deleteBusy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              Delete sheet
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function MessagesBoard() {
  const admin = useAdmin((s) => s.admin);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(true);
  const [author, setAuthor] = useState("");
  const [content, setContent] = useState("");
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/messages", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) setMessages(json.messages ?? []);
    } catch {
      // silent — list stays as is
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const post = async () => {
    if (!author.trim() || !content.trim()) {
      toast({ title: "Both fields are required", description: "Add your name and the message." });
      return;
    }
    setPosting(true);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ author, content }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Failed to post");
      setContent("");
      await load();
      toast({ title: "Message posted", description: "Your team can see it now." });
    } catch (e) {
      toast({
        title: "Could not post",
        description: e instanceof Error ? e.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setPosting(false);
    }
  };

  const removeMessage = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/messages?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Could not delete the message.");
      setMessages((list) => list.filter((m) => m.id !== id));
      toast({ title: "Message deleted" });
    } catch (e) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : "Try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <Card className="flex flex-col lg:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageSquareText className="h-5 w-5 text-primary" aria-hidden="true" /> Team Messages
        </CardTitle>
        <CardDescription>Share notes, instructions and reminders with the whole team</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <div className="space-y-2">
          <Input
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            name="author"
            autoComplete="off"
            aria-label="Your name"
            placeholder="Your name…"
          />
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            name="message"
            aria-label="Message"
            placeholder="Write a message… (e.g. 'Client meeting at 5pm, prepare Shopify quote')"
            rows={3}
          />
          <Button
            onClick={post}
            disabled={posting}
            className="w-full"
          >
            <Send className="mr-1.5 h-4 w-4" />
            {posting ? "Posting…" : "Post message"}
          </Button>
        </div>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : messages.length ? (
          /* borderless scroll region — message rows carry the only boxes (two levels deep, no card-in-card) */
          <div className="max-h-[420px] min-h-0 flex-1 overflow-auto pr-1">
            <div className="space-y-2">
              {messages.map((m) => (
                <div key={m.id} className="group/msg flex gap-2.5 rounded-xl border bg-card p-3">
                  <div
                    aria-hidden="true"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary ring-1 ring-primary/20"
                  >
                    {m.author.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1 text-sm font-semibold text-foreground">
                        <User className="h-3 w-3 text-muted-foreground" />
                        {m.author}
                      </p>
                      <span className="shrink-0 text-[10px] text-muted-foreground">{timeAgo(m.createdAt)}</span>
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground/80">{m.content}</p>
                  </div>
                  {admin && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete message from ${m.author}`}
                      onClick={() => removeMessage(m.id)}
                      className="h-6 w-6 shrink-0 self-start text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover/msg:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-md border border-dashed py-10 text-center">
            <StickyNote className="h-8 w-8 text-foreground/20" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">No messages yet — be the first to post one!</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
