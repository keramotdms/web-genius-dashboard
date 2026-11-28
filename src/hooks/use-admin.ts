"use client";

import { create } from "zustand";

/**
 * Client-side admin session state. The cookie is HttpOnly — the store only
 * tracks what the server confirms via /api/admin/session, so UI gating is a
 * rendering convenience while every mutation is re-checked server-side.
 */

interface AdminState {
  admin: boolean;
  /** false until the first password is created (setup mode) */
  hasPassword: boolean;
  /** true once the session check has completed at least once */
  checked: boolean;
  busy: boolean;
  refresh: () => Promise<void>;
  login: (password: string) => Promise<{ ok: boolean; error?: string; setup?: boolean }>;
  logout: () => Promise<void>;
}

export const useAdmin = create<AdminState>((set) => ({
  admin: false,
  hasPassword: false,
  checked: false,
  busy: false,

  refresh: async () => {
    try {
      const res = await fetch("/api/admin/session", { cache: "no-store" });
      const json = await res.json();
      set({
        admin: Boolean(json?.authenticated),
        hasPassword: Boolean(json?.hasPassword),
        checked: true,
      });
    } catch {
      set({ admin: false, checked: true });
    }
  },

  login: async (password: string) => {
    set({ busy: true });
    try {
      const res = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        return { ok: false, error: json?.error ?? "Login failed. Please try again." };
      }
      set({ admin: true, hasPassword: true, checked: true });
      return { ok: true, setup: Boolean(json.setup) };
    } catch {
      return { ok: false, error: "Network error — please try again." };
    } finally {
      set({ busy: false });
    }
  },

  logout: async () => {
    set({ busy: true });
    try {
      await fetch("/api/admin/session", { method: "DELETE" });
    } catch {
      /* cookie clear is best-effort; server sessions expire anyway */
    } finally {
      set({ admin: false, busy: false });
    }
  },
}));
