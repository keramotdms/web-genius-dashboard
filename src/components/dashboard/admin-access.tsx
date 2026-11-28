"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/hooks/use-admin";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, LogOut, ShieldCheck } from "lucide-react";

/**
 * Header admin access control — sign-in dialog (with first-time password
 * setup) plus the signed-in pill. Sits next to "Sync now" in the dashboard
 * header and matches its compact visual language.
 */
export default function AdminAccess() {
  const admin = useAdmin((s) => s.admin);
  const hasPassword = useAdmin((s) => s.hasPassword);
  const checked = useAdmin((s) => s.checked);
  const busy = useAdmin((s) => s.busy);
  const refresh = useAdmin((s) => s.refresh);
  const login = useAdmin((s) => s.login);
  const logout = useAdmin((s) => s.logout);

  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    refresh();
  }, [refresh]);

  const submit = async () => {
    setError("");
    if (!hasPassword && password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    const res = await login(password);
    if (!res.ok) {
      setError(res.error ?? "Login failed.");
      return;
    }
    setPassword("");
    setConfirm("");
    setOpen(false);
    toast({
      title: res.setup ? "Admin password created" : "Welcome back, Admin",
      description: res.setup
        ? "This password now unlocks content management across the dashboard."
        : "You can manage templates, references and instruction sheets.",
    });
  };

  const signOut = async () => {
    await logout();
    toast({ title: "Signed out", description: "Admin mode is off." });
  };

  return (
    <>
      {admin ? (
        <div className="flex items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-400/30 bg-teal-400/10 px-3 py-1.5 text-xs font-semibold text-teal-300"
            title="Signed in as admin — management controls are unlocked"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Admin
          </span>
          <Button size="sm" variant="ghost" onClick={signOut} disabled={busy} className="text-muted-foreground">
            <LogOut className="mr-1 h-3.5 w-3.5" /> Log out
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)} className="border-border bg-background">
          <ShieldCheck className="mr-1 h-4 w-4" />
          Admin
        </Button>
      )}

      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            setError("");
            setPassword("");
            setConfirm("");
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
              <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
            </div>
            <DialogTitle>{hasPassword ? "Admin sign in" : "Set up admin access"}</DialogTitle>
            <DialogDescription>
              {hasPassword
                ? "Enter your admin password to manage templates, references and instruction sheets."
                : "First time here — create an admin password (min 8 characters). It will unlock content management on this dashboard."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="admin-password">
                {hasPassword ? "Password" : "Create password"}
              </Label>
              <Input
                id="admin-password"
                type="password"
                autoComplete={hasPassword ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                aria-label={hasPassword ? "Admin password" : "New admin password"}
              />
            </div>
            {!hasPassword && (
              <div className="space-y-1.5">
                <Label htmlFor="admin-confirm">Confirm password</Label>
                <Input
                  id="admin-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && submit()}
                  aria-label="Confirm admin password"
                />
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy || !password.trim() || (!hasPassword && !confirm.trim())}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              {hasPassword ? "Sign in" : "Create & sign in"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
