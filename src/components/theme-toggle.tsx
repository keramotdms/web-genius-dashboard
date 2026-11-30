"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { applyTheme, useTheme } from "@/hooks/use-theme";

/**
 * Header theme toggle — the one control that flips the Signal system
 * between the midnight canvas (default) and the daylight canvas.
 * Choice persists in localStorage ("wg-theme"); the pre-paint script in
 * layout.tsx applies it before first paint, so there is no flash.
 *
 * Renders identical markup on server and first client render (dark state)
 * and syncs to the live class after mount — no hydration mismatch.
 */
export function ThemeToggle() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  return (
    <Button
      variant="outline"
      size="icon"
      className="size-9 shrink-0"
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Switch to light theme" : "Switch to dark theme"}
      onClick={() => applyTheme(isDark ? "light" : "dark")}
    >
      {/* sun = "click for light", moon = "click for dark" */}
      {isDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </Button>
  );
}
