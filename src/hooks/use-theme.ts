"use client";

import { useEffect, useState } from "react";

/* The two themes of the Signal system. "dark" is the product default —
   <html> always renders with class="dark", so no saved preference or a
   saved "dark" both mean the midnight palette. */
export type Theme = "dark" | "light";

export const THEME_STORAGE_KEY = "wg-theme";

/** Apply a theme choice: flip the class, persist it, sync browser chrome. */
export function applyTheme(next: Theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    /* private mode — session-only theme is fine */
  }
  document.documentElement.classList.toggle("dark", next === "dark");
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute("content", next === "dark" ? "#0b1122" : "#f2f5fa");
  // charts (recharts literals) and the toggle re-read this
  window.dispatchEvent(new Event("wg-theme-change"));
}

/**
 * Theme state for components that need concrete colors (recharts passes
 * SVG attributes that can't use CSS vars). Starts "dark" on both server
 * and client — the same value SSR rendered — then syncs to the live class.
 */
export function useTheme(): { theme: Theme; isDark: boolean } {
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    const read = () =>
      setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
    read();
    window.addEventListener("wg-theme-change", read);
    return () => window.removeEventListener("wg-theme-change", read);
  }, []);

  return { theme, isDark: theme === "dark" };
}
