/* Data colour TOKENS — one muted categorical palette per theme.
   Amber (the accent) leads because the lead series IS the subject — revenue;
   the steel-blue family carries context so nothing competes with actions.
   No violet/purple/pink: the page design never wears them (taste rule).
   These mirror the CSS tokens in globals.css (--chart-1…5, --border,
   --muted-foreground, --popover, --card-foreground). They live here as
   literals on purpose: recharts passes colours as SVG presentation
   attributes and inline styles, which need concrete values — var() in an
   attribute is not reliable across browsers. Components read them through
   getChartColors/getChartUI with the theme from useTheme(), so a theme
   toggle re-renders every chart with the right literals. */
export type ChartTheme = "dark" | "light";

const CHART_COLORS_DARK = [
  "#fbbf24", // amber-400 — lead (the subject: revenue/sales)
  "#60a5fa", // blue-400 — context
  "#8fa3c0", // steel-300
  "#22d3ee", // cyan-400
  "#34d399", // emerald-400
  "#fcd34d", // amber-300
  "#c3d0e8", // steel-200
  "#7dd3fc", // sky-300
  "#fb923c", // orange-400
  "#67e8f9", // cyan-300
];

/* Light canvas: -600/-700 shades — 300/400-level pastels wash out on white. */
const CHART_COLORS_LIGHT = [
  "#d97706", // amber-600 — lead
  "#2563eb", // blue-600 — context
  "#64748b", // steel-500
  "#0891b2", // cyan-600
  "#059669", // emerald-600
  "#b45309", // amber-700
  "#475569", // steel-600
  "#0284c7", // sky-600
  "#ea580c", // orange-600
  "#0e7490", // cyan-700
];

export function getChartColors(theme: ChartTheme) {
  return theme === "dark" ? CHART_COLORS_DARK : CHART_COLORS_LIGHT;
}

/* Shared chart chrome — grid, ticks, tooltip panel, per theme.
   Every chart reads these so all axes and tooltips stay one system. */
const CHART_UI_DARK = {
  grid: "#1e2a44",
  tick: "#9db0d0",
  tickStrong: "#edf1fa",
  cursor: "#18233c",
  sales: "#fbbf24",
  targetLine: "#7c8fb0",
  targetBar: "#4a5a80",
  /** non-lead bars in a two-tone chart (lead = sales amber, rest = steel) */
  barRest: "#52648a",
  tooltip: {
    backgroundColor: "#0e1728",
    border: "1px solid #24314e",
    borderRadius: "10px",
    color: "#edf1fa",
    fontSize: "12px",
    boxShadow: "0 8px 24px -8px rgb(0 0 0 / 0.6)",
  },
} as const;

const CHART_UI_LIGHT = {
  grid: "#dde4f0",
  tick: "#52617c",
  tickStrong: "#1b2537",
  cursor: "#eef2f8",
  sales: "#d97706",
  targetLine: "#64748b",
  targetBar: "#c3cfdf",
  barRest: "#7c8fb0",
  tooltip: {
    backgroundColor: "#ffffff",
    border: "1px solid #dbe2ee",
    borderRadius: "10px",
    color: "#1b2537",
    fontSize: "12px",
    boxShadow: "0 8px 24px -8px rgb(15 23 42 / 0.18)",
  },
} as const;

export function getChartUI(theme: ChartTheme) {
  return theme === "dark" ? CHART_UI_DARK : CHART_UI_LIGHT;
}

export function money(n: number, digits = 0): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(n);
}

export function shortDate(d: string): string {
  const dt = new Date(d + "T00:00:00");
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 40);
  }
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/* Platform badges — tonal tints (bg 400/10 · text 300 · border 400/25),
   flat, no gradients, one formula for every hue. On the light canvas the
   300/400 palette vars are remapped to -700 shades in globals.css, so the
   same classes stay readable without per-theme strings here. */
const PLATFORM_STYLES: Record<string, string> = {
  Shopify: "bg-emerald-400/10 text-emerald-300 border-emerald-400/25",
  WordPress: "bg-cyan-400/10 text-cyan-300 border-cyan-400/25",
  Wix: "bg-orange-400/10 text-orange-300 border-orange-400/25",
  Squarespace: "bg-amber-400/10 text-amber-300 border-amber-400/25",
  Webflow: "bg-secondary text-secondary-foreground/70 border-border",
  Other: "bg-secondary text-secondary-foreground/70 border-border",
};

export function platformClass(p: string): string {
  return PLATFORM_STYLES[p] ?? PLATFORM_STYLES.Other;
}

/** Badge colors for the 20 website categories — one tonal rotating palette. */
export function websiteCategoryClass(t: string): string {
  const map: Record<string, string> = {
    "E-commerce Based (Product Selling) Website": "bg-emerald-400/10 text-emerald-300 border-emerald-400/25",
    "Dropshipping / Affiliate Marketing Website": "bg-sky-400/10 text-sky-300 border-sky-400/25",
    "Professional Service-Based Website": "bg-cyan-400/10 text-cyan-300 border-cyan-400/25",
    "Agency (Agency Business-Based) Website": "bg-orange-400/10 text-orange-300 border-orange-400/25",
    "Corporate / Company Profile Website": "bg-secondary text-secondary-foreground/70 border-border",
    "Portfolio (Personal / Creative) Website": "bg-amber-400/10 text-amber-300 border-amber-400/25",
    "News Portal Website": "bg-rose-400/10 text-rose-300 border-rose-400/25",
    "Blog / Magazine Website": "bg-yellow-400/10 text-yellow-300 border-yellow-400/25",
    "LMS (Learning Management System) Website": "bg-lime-400/10 text-lime-300 border-lime-400/25",
    "Landing Page Website": "bg-sky-400/10 text-sky-300 border-sky-400/25",
    "Sales Funnel Website": "bg-amber-400/10 text-amber-300 border-amber-400/25",
    "SaaS (Software as a Service) Website": "bg-emerald-400/10 text-emerald-300 border-emerald-400/25",
    "Membership / Subscription Website": "bg-orange-400/10 text-orange-300 border-orange-400/25",
    "Booking / Appointment Website": "bg-green-400/10 text-green-300 border-green-400/25",
    "Real Estate / Property Listing Website": "bg-cyan-400/10 text-cyan-300 border-cyan-400/25",
    "Directory / Listing Website": "bg-secondary text-secondary-foreground/70 border-border",
    "Job Portal Website": "bg-yellow-400/10 text-yellow-300 border-yellow-400/25",
    "Event / Conference Website": "bg-rose-400/10 text-rose-300 border-rose-400/25",
    "Forum / Community Website": "bg-sky-400/10 text-sky-300 border-sky-400/25",
    "Non-Profit / NGO / Charity Website": "bg-lime-400/10 text-lime-300 border-lime-400/25",
  };
  return map[t] ?? "bg-secondary text-secondary-foreground/70 border-border italic";
}

/** Badge colors for the big-client hunting labels — flat tints, no gradients. */
export function siteLabelClass(label: string): string {
  const map: Record<string, string> = {
    "Premium Website": "bg-amber-400/10 text-amber-300 border-amber-400/30",
    "Large Website": "bg-cyan-400/10 text-cyan-300 border-cyan-400/30",
    "High Value Project's Website": "bg-rose-400/10 text-rose-300 border-rose-400/30",
  };
  return map[label] ?? "bg-secondary text-secondary-foreground/70 border-border";
}

export function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}
