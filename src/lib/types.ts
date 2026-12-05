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
  /** all service lines combined for that day */
  sales: number;
  /** CMS-platform sales only — the daily target is a CMS target */
  cms: number;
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
   *            Squarespace, Webflow). The member target is a CMS target:
   *  progress/gap run on cmsSales, not the all-lines achievement.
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
  /** target − cmsSales — the target is a CMS target, so the gap is CMS-only */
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
  /** the MONTH TARGET = the CMS target — the CMS table's Total-row CMS Target
   *  (the sum of the team's per-member CMS targets); NOT the sheet's legacy
   *  all-lines "MONTH TARGET" cell */
  monthTarget: number;
  /** CMS achievement — the month target is a CMS target, so the headline
   *  comparison (target vs achievement vs gap) runs on CMS sales only.
   *  Same number as cmsSales below. */
  achievement: number;
  /** every service line combined (CMS + others) — the order-book total */
  totalSales: number;
  awayFromTarget: number;
  achievementPct: number;
  greenSales: number;
  repeatOrders: number;
  dailyAvgSales: number;
  /** daily pace of CMS sales only — the honest comparison against the
   *  (CMS) fixed daily target */
  dailyAvgCms: number;
  fixedDailyTarget: number;
  totalOrders: number;
  deliveredOrders: number;
  wipOrders: number;
  /** revenue by CMS platform and by source — built from CMS orders only,
   *  the Overview is a CMS dashboard */
  byService: Record<string, number>;
  bySource: Record<string, number>;
  byStatus: Record<string, number>;
  /** service-line totals across the whole team (CMS platforms vs the rest)
   *  and the cross-sell total — mirrors the per-member split below */
  cmsSales: number;
  otherSales: number;
  crossSales: number;
  /** CMS-only slices — the Overview's cards count CMS orders only */
  cmsOrders: number;
  cmsDelivered: number;
  cmsWip: number;
  /** fresh-client (green) and repeat (yellow) sales on CMS orders only */
  cmsGreen: number;
  cmsYellow: number;
  /** query/brief-sourced sales on CMS orders only */
  cmsQueryOrders: number;
  cmsQueryRevenue: number;
  cmsBriefOrders: number;
  cmsBriefRevenue: number;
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
  /** the admin-managed CMS Sales Team (CmsTeamMember table) — the client's
   *  team filter, CMS chips and placeholder rows follow this live roster;
   *  clients fall back to the built-in list when missing */
  cmsTeam?: string[];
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
