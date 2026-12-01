export interface SalesOrder {
  id: string;
  employee: string;
  department: string;
  date: string;
  source: string;
  profile: string;
  clientId: string;
  orderNo: string;
  service: string;
  status: string;
  amount: number;
  fresh: string;
  /** where the row came from: "sheet" (synced) or "ui" (added in the dashboard) */
  origin?: string;
}

export interface DailyPoint {
  date: string;
  sales: number;
  target: number;
}

export interface MemberPerf {
  name: string;
  target: number;
  achievement: number;
  green: number;
  yellow: number;
  gap: number;
  orders: number;
  queries: number;
  converted: number;
  convRatio: number;
  hasTarget: boolean;
  /** row-level evidence from the sales data sheet */
  queryOrders: number;
  queryRevenue: number;
  briefOrders: number;
  briefRevenue: number;
  /** service-line split (all lines combined = achievement)
   *  CMS     — orders on the CMS platforms (WordPress, Wix, Shopify,
   *            Squarespace, Webflow)
   *  Others  — every other service line (custom development, and anything
   *            new the sheet introduces later)
   *  Cross-sell — orders whose source is "Cross_Sell" (extra service sold
   *            to an existing client) */
  cmsSales: number;
  otherSales: number;
  crossSales: number;
  /** listed on the CMS roster but has no rows in the sheet yet */
  placeholder?: boolean;
}

export interface Quote {
  id: string;
  title: string;
  body: string;
  /** true when added from the dashboard (stored in the app database) */
  custom?: boolean;
}

export interface RefSite {
  /** Level 1 — CMS Category: WordPress, Wix, Shopify, Squarespace, Webflow */
  platform: string;
  /** Level 2 — Website Category: E-commerce Based, News Portal, LMS, Landing Page… (20 types) */
  websiteCategory: string;
  /** Level 3 — Business Name Category: Housekeeping & Cleaning Services, Bakery Shop… */
  businessCategory: string;
  /** original category text from the sheet (kept for search/traceability) */
  category: string;
  url: string;
  /** big-client hunting labels: Premium Website / Large Website / High Value Project's Website */
  labels?: string[];
  /** true when added manually from the dashboard (stored in the app database) */
  custom?: boolean;
  /** DB id for custom sites (needed for deletion) */
  id?: string;
  /** NEW TAXONOMY — derived core category (one of the 8 cores, or "Out of the Box") */
  coreCategory?: string;
  /** NEW TAXONOMY — derived sub-category inside the core (or "Out of the Box") */
  subCategory?: string;
  /** how the core/sub pair was derived: direct (stored new name), rule (legacy
   * map) or review (unresolved — AI migration / admin review pending) */
  subSource?: "direct" | "rule" | "review";
}

export interface SourceStat {
  source: string;
  orders: number;
  revenue: number;
  delivered: number;
  wip: number;
  avg: number;
  pct: number;
}

/** One stored month in the app database (MonthlySnapshot summary — no raw rows). */
export interface MonthSummary {
  monthKey: string;
  monthLabel: string;
  ordersCount: number;
  totalSales: number;
  cmsSales: number;
  otherSales: number;
  crossSales: number;
  syncedAt: string;
}

/** Per-member numbers for one stored month (computed from the stored raw rows). */
export interface MonthMemberRow {
  name: string;
  target: number;
  hasTarget: boolean;
  totalSales: number;
  cmsSales: number;
  otherSales: number;
  crossSales: number;
  orders: number;
  gap: number;
}

/** One stored month with its per-member breakdown (GET /api/history?month=…). */
export interface MonthDetail extends MonthSummary {
  members: MonthMemberRow[];
}

export interface FunnelStats {
  /** total queries handled (from the dashboard sheet's aggregate table) */
  queries: number;
  /** queries that converted (from the dashboard sheet's aggregate table) */
  converted: number;
  convRate: number;
  /** row-level evidence computed from the sales data sheet */
  queryOrders: number;
  queryRevenue: number;
  briefOrders: number;
  briefRevenue: number;
}

export interface GuideRow {
  platform: string;
  definition: string;
  access: string;
  benefits: string;
  limitations: string;
  salesTip: string;
}

export interface InstructionItem {
  /** stable id — sheet items: "sheet:<section>::<link>", dashboard items: DB id */
  id: string;
  title: string;
  link: string;
  note?: string;
  /** true when added from the dashboard (stored in the app database) */
  custom?: boolean;
}

export interface InstructionSection {
  section: string;
  items: InstructionItem[];
}

export interface Kpis {
  monthLabel: string;
  monthTarget: number;
  achievement: number;
  awayFromTarget: number;
  achievementPct: number;
  greenSales: number;
  repeatOrders: number;
  dailyAvgSales: number;
  fixedDailyTarget: number;
  totalOrders: number;
  deliveredOrders: number;
  wipOrders: number;
  byService: Record<string, number>;
  bySource: Record<string, number>;
  byStatus: Record<string, number>;
  /** service-line totals across the whole team (CMS platforms vs the rest)
   *  and the cross-sell total — mirrors the per-member split below */
  cmsSales: number;
  otherSales: number;
  crossSales: number;
}

export interface DashboardData {
  monthLabel: string;
  /** "2026-11" — the month this dashboard covers; used to key the monthly
   *  snapshots stored in the app database */
  monthKey: string;
  sheetTitle: string;
  fetchedAt: string;
  source: string;
  orders: SalesOrder[];
  daily: DailyPoint[];
  kpis: Kpis;
  members: MemberPerf[];
  /** normalized names the manager removed — the UI keeps static placeholder
      chips (CMS roster) from re-listing them; names only, nothing sensitive */
  removedKeys?: string[];
  /** true when the requesting browser has a valid admin session — drives the
      manage-members controls on the Individual Performance section */
  isAdmin?: boolean;
  quotes: Quote[];
  references: RefSite[];
  guide: GuideRow[];
  instructions: InstructionSection[];
  sourceStats: SourceStat[];
  funnel: FunnelStats;
}
