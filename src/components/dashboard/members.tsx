"use client";

import { useEffect, useMemo, useState } from "react";
import type { DashboardData, MemberPerf, MonthDetail, MonthSummary } from "@/lib/types";
import type { MemberChangeRow } from "@/lib/member-list";
import { CMS_SALES_TEAM, isCmsSalesMember, normKey } from "@/lib/cms-team";
import { useTheme } from "@/hooks/use-theme";
import { getChartColors, getChartUI, money, pct } from "@/components/dashboard/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Award,
  ClipboardList,
  Crown,
  Filter,
  History,
  Layers,
  MessageSquareQuote,
  Send,
  Target,
  TrendingUp,
  Undo2,
  UserMinus,
  UserPlus,
  UsersRound,
} from "lucide-react";

type SortKey =
  | "achievement"
  | "target"
  | "cmsSales"
  | "otherSales"
  | "crossSales"
  | "green"
  | "yellow"
  | "orders"
  | "convRatio"
  | "queryRevenue";
type TeamFilter = "all" | "cms";

function TeamChip({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
        active
          ? "border-primary bg-primary text-primary-foreground shadow-none"
          : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-primary"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

export default function Members({ data, reload }: { data: DashboardData; reload?: () => void | Promise<void> }) {
  const { theme } = useTheme();
  const chart = getChartUI(theme);
  const chartColors = getChartColors(theme);
  // default ranking = CMS sales — the target is a CMS target
  const [sortKey, setSortKey] = useState<SortKey>("cmsSales");
  const [asc, setAsc] = useState(false);
  const [teamFilter, setTeamFilter] = useState<TeamFilter>("all");
  const funnel = data.funnel;
  const isAdmin = !!data.isAdmin;
  const removedKeys = useMemo(() => new Set(data.removedKeys ?? []), [data.removedKeys]);

  // ── admin: manage members (add / remove) ──
  const [manageOpen, setManageOpen] = useState(false);
  const [changes, setChanges] = useState<MemberChangeRow[] | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState("");
  const [manageError, setManageError] = useState("");

  const loadChanges = async () => {
    try {
      const res = await fetch("/api/admin/members", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Failed to load changes");
      setChanges(json.changes as MemberChangeRow[]);
    } catch (e) {
      setManageError(e instanceof Error ? e.message : "Failed to load changes");
    }
  };

  const toggleManage = () => {
    const next = !manageOpen;
    setManageOpen(next);
    setManageError("");
    if (next && !changes) void loadChanges();
  };

  const memberAction = async (body: Record<string, unknown>, busyKey: string) => {
    setBusy(busyKey);
    setManageError("");
    try {
      const res = await fetch("/api/admin/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Failed to update the member list");
      setNewName("");
      await loadChanges();
      await reload?.();
    } catch (e) {
      setManageError(e instanceof Error ? e.message : "Failed to update the member list");
    } finally {
      setBusy("");
    }
  };

  const undoChange = async (nameKey: string, busyKey: string) => {
    setBusy(busyKey);
    setManageError("");
    try {
      const res = await fetch(`/api/admin/members?nameKey=${encodeURIComponent(nameKey)}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Failed to undo");
      await loadChanges();
      await reload?.();
    } catch (e) {
      setManageError(e instanceof Error ? e.message : "Failed to undo");
    } finally {
      setBusy("");
    }
  };

  const addedByAdmin = (changes ?? []).filter((c) => c.kind === "added");
  const removedByAdmin = (changes ?? []).filter((c) => c.kind === "removed");

  // ── monthly history (the app database's own stored months) ──
  const [months, setMonths] = useState<MonthSummary[] | null>(null);
  const [selMonth, setSelMonth] = useState("");
  const [monthDetail, setMonthDetail] = useState<MonthDetail | null>(null);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/history", { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || "Failed to load history");
        if (!alive) return;
        const list = json.months as MonthSummary[];
        setMonths(list);
        if (list.length > 0) setSelMonth((cur) => cur || list[0].monthKey);
      } catch (e) {
        if (alive) setHistError(e instanceof Error ? e.message : "Failed to load history");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!selMonth) return;
    let alive = true;
    setHistLoading(true);
    setHistError("");
    (async () => {
      try {
        const res = await fetch(`/api/history?month=${encodeURIComponent(selMonth)}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || "Failed to load the month");
        if (alive) setMonthDetail(json.month as MonthDetail);
      } catch (e) {
        if (alive) {
          setHistError(e instanceof Error ? e.message : "Failed to load the month");
          setMonthDetail(null);
        }
      } finally {
        if (alive) setHistLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [selMonth]);

  // CMS roster members that have no rows in the sheet yet — shown as zero rows
  // in the CMS view so the manager still sees the full team list. Members the
  // admin removed (laid off / resigned) are kept out of the placeholders too.
  const cmsPlaceholders = useMemo<MemberPerf[]>(() => {
    const known = new Set(data.members.map((m) => normKey(m.name)));
    return CMS_SALES_TEAM.filter(
      (listed) => !known.has(normKey(listed)) && !removedKeys.has(normKey(listed))
    ).map((listed) => ({
      name: listed,
      target: 0,
      achievement: 0,
      green: 0,
      yellow: 0,
      gap: 0,
      orders: 0,
      queries: 0,
      converted: 0,
      convRatio: 0,
      hasTarget: false,
      queryOrders: 0,
      queryRevenue: 0,
      briefOrders: 0,
      briefRevenue: 0,
      cmsSales: 0,
      otherSales: 0,
      crossSales: 0,
      placeholder: true,
    }));
  }, [data.members, removedKeys]);

  const visibleMembers = useMemo(
    () => (teamFilter === "cms" ? [...data.members.filter((m) => isCmsSalesMember(m.name)), ...cmsPlaceholders] : data.members),
    [data.members, teamFilter, cmsPlaceholders]
  );

  // top performer = the best CMS seller (the target is a CMS target)
  const topPerformer = useMemo(
    () =>
      visibleMembers.reduce(
        (best, m) => (m.cmsSales > best.cmsSales ? m : best),
        visibleMembers[0] ?? { name: "", cmsSales: 0 } as MemberPerf
      ),
    [visibleMembers]
  );

  const sorted = useMemo(() => {
    const arr = [...visibleMembers];
    arr.sort((a, b) => {
      const diff = (b[sortKey] as number) - (a[sortKey] as number);
      return asc ? -diff : diff;
    });
    return arr;
  }, [visibleMembers, sortKey, asc]);

  const chartData = useMemo(
    () =>
      [...visibleMembers]
        .filter((m) => m.cmsSales > 0 || m.target > 0)
        .sort((a, b) => b.cmsSales - a.cmsSales)
        .slice(0, 10)
        .map((m) => ({
          name: m.name.split(" ").slice(-2).join(" "),
          CMS: m.cmsSales,
          Target: m.target,
        })),
    [visibleMembers]
  );

  const withTarget = data.members.filter((m) => m.hasTarget).length;
  const cmsCount = data.members.filter((m) => isCmsSalesMember(m.name)).length + cmsPlaceholders.length;

  const head: Array<{ key: SortKey | null; label: string; cls?: string }> = [
    { key: null, label: "Member" },
    { key: "target", label: "Target" },
    { key: "achievement", label: "Total Sales" },
    { key: "cmsSales", label: "CMS Sales" },
    { key: "otherSales", label: "Others" },
    { key: "crossSales", label: "Cross-sell" },
    { key: "green", label: "Green" },
    { key: "yellow", label: "Yellow" },
    { key: null, label: "Progress" },
    { key: null, label: "Gap" },
    { key: "orders", label: "Orders" },
    { key: null, label: "Queries" },
    { key: null, label: "Query Sales" },
    { key: "convRatio", label: "Conv." },
    ...(isAdmin ? [{ key: null as SortKey | null, label: "" }] : []),
  ];

  const toggleSort = (key: SortKey | null) => {
    if (!key) return;
    if (key === sortKey) setAsc(!asc);
    else {
      setSortKey(key);
      setAsc(false);
    }
  };

  // funnel visual: counts only (queries = full width, converted proportional)
  const totalRevenueHint = data.kpis.totalSales || 1;
  const funnelSteps = [
    { label: "Queries handled", value: funnel.queries, color: "bg-sky-400", icon: MessageSquareQuote, widthPct: 100 },
    {
      label: "Converted to orders",
      value: funnel.converted,
      color: "bg-emerald-400",
      icon: Target,
      widthPct: funnel.queries ? Math.max((funnel.converted / funnel.queries) * 100, 2) : 2,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="border-border bg-card text-muted-foreground">
          {data.members.length} members
        </Badge>
        <Badge variant="outline" className="border-border bg-accent text-accent-foreground">
          {withTarget} with targets
        </Badge>
        {topPerformer?.cmsSales > 0 && (
          <Badge variant="outline" className="gap-1 border-amber-400/25 bg-amber-400/10 text-amber-300">
            <Crown className="h-3.5 w-3.5" /> Top CMS seller: {topPerformer.name} ({money(topPerformer.cmsSales)})
          </Badge>
        )}
      </div>

      {/* ── Team filter ── */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <UsersRound className="h-4 w-4 text-primary" aria-hidden="true" /> Team filter
        </span>
        <div className="flex flex-wrap gap-2">
          <TeamChip active={teamFilter === "all"} onClick={() => setTeamFilter("all")}>
            All Members ({data.members.length})
          </TeamChip>
          <TeamChip active={teamFilter === "cms"} onClick={() => setTeamFilter("cms")} icon={<UsersRound className="h-3.5 w-3.5" />}>
            CMS Sales Team ({cmsCount})
          </TeamChip>
        </div>
        <p className="w-full text-[11px] text-muted-foreground sm:w-auto sm:flex-1 sm:text-right">
          filters the Top-10 chart &amp; individual table below
        </p>
      </div>

      {/* ── Query → Sales Conversion Funnel ── */}
      <Card className="rounded-xl">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Filter className="h-5 w-5 text-primary" aria-hidden="true" />
                Query → Sales Conversion Funnel
              </CardTitle>
              <CardDescription>
                How many queries &amp; briefs each channel produced — and how much sales they closed
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 rounded-full border bg-accent px-4 py-1.5 text-sm font-semibold text-accent-foreground">
              Conversion rate: {pct(funnel.convRate)}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          {/* funnel bars */}
          <div className="space-y-3">
            {funnelSteps.map((s) => (
              <div key={s.label} className="flex items-center gap-3">
                <div className="flex w-44 shrink-0 items-center gap-2 text-sm font-medium text-foreground">
                  <s.icon className="h-4 w-4 text-primary" /> {s.label}
                </div>
                <div className="h-7 flex-1 overflow-hidden rounded-lg bg-muted">
                  <div
                    className={`h-full rounded-lg ${s.color}`}
                    style={{ width: `${s.widthPct}%` }}
                  />
                </div>
                <div className="w-24 shrink-0 text-right text-sm font-bold tabular-nums text-foreground">
                  {s.value}
                </div>
              </div>
            ))}
            {/* revenue bar — own scale */}
            <div className="flex items-center gap-3">
              <div className="flex w-44 shrink-0 items-center gap-2 text-sm font-medium text-foreground">
                <TrendingUp className="h-4 w-4 text-amber-400" /> Revenue from queries
              </div>
              <div className="h-7 flex-1 overflow-hidden rounded-lg bg-muted">
                <div
                  className="h-full rounded-lg bg-amber-400"
                  style={{ width: `${Math.max(Math.min((funnel.queryRevenue / Math.max(totalRevenueHint, 1)) * 100, 100), 2)}%` }}
                />
              </div>
              <div className="w-24 shrink-0 text-right text-sm font-bold tabular-nums text-foreground">{money(funnel.queryRevenue)}</div>
            </div>
          </div>

          {/* funnel stat chips — flat cards, meaning in the tonal icon */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { icon: MessageSquareQuote, chip: "bg-accent text-accent-foreground", label: "Queries handled", value: String(funnel.queries), sub: "tracked on the dashboard sheet" },
              { icon: Target, chip: "bg-emerald-400/10 text-emerald-300", label: "Queries converted", value: String(funnel.converted), sub: `${pct(funnel.convRate)} of all queries` },
              { icon: ClipboardList, chip: "bg-amber-400/10 text-amber-300", label: "Query-sourced sales", value: money(funnel.queryRevenue), sub: `${funnel.queryOrders} orders from Conversion/Query` },
              { icon: Send, chip: "bg-accent/60 text-accent-foreground", label: "Brief-sourced sales", value: money(funnel.briefRevenue), sub: `${funnel.briefOrders} orders from Brief/Invitation` },
            ].map((c) => (
              <div key={c.label} className="rounded-lg border bg-card p-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <span aria-hidden="true" className={`flex h-6 w-6 items-center justify-center rounded-md ${c.chip}`}>
                    <c.icon className="h-3.5 w-3.5" />
                  </span>
                  {c.label}
                </p>
                <p className="mt-1.5 text-xl font-bold tracking-tight tabular-nums text-foreground">{c.value}</p>
                <p className="text-[11px] text-muted-foreground">{c.sub}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* ── Order source performance ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Order Source Performance</CardTitle>
          <CardDescription>
            Every channel the team sells through — how many orders and how much revenue each brings
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* native overflow container — Radix ScrollArea fails to clip this table
              and rows used to escape below the page footer */}
          <div className="w-full overflow-x-auto rounded-md border">
            <Table className="min-w-[720px]">
              <TableHeader>
                <TableRow className="bg-muted/60">
                  <TableHead>Source</TableHead>
                  <TableHead>Orders</TableHead>
                  <TableHead>Revenue</TableHead>
                  <TableHead>% of Revenue</TableHead>
                  <TableHead>Delivered</TableHead>
                  <TableHead>In Progress</TableHead>
                  <TableHead>Avg Order</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.sourceStats.map((s, i) => (
                  <TableRow key={s.source}>
                    <TableCell className="font-medium">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ background: chartColors[i % chartColors.length] }}
                        />
                        {s.source}
                      </span>
                    </TableCell>
                    <TableCell>{s.orders}</TableCell>
                    <TableCell className="font-semibold text-foreground">{money(s.revenue)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-sky-400"
                            style={{ width: `${Math.min(s.pct, 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground">{s.pct}%</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-emerald-400">{s.delivered}</TableCell>
                    <TableCell className="text-sky-300">{s.wip}</TableCell>
                    <TableCell>{money(s.avg)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">CMS Achievement vs Target — Top 10</CardTitle>
          <CardDescription>
            Ranked by CMS sales — the monthly target is a CMS target
            {teamFilter === "cms" ? " · showing CMS Sales Team only" : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="h-[380px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical" margin={{ top: 0, right: 24, left: 10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
              <XAxis type="number" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
              <YAxis dataKey="name" type="category" width={130} tick={{ fontSize: 11, fill: chart.tickStrong }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: chart.cursor }} formatter={(v: number) => money(v)} contentStyle={chart.tooltip} labelStyle={{ color: chart.tickStrong }} />
              <Legend />
              <Bar dataKey="Target" fill={chart.targetBar} radius={[0, 4, 4, 0]} barSize={9} />
              <Bar dataKey="CMS" fill={chart.sales} radius={[0, 4, 4, 0]} barSize={9}>
                {chartData.map((_, i) => (
                  <Cell key={i} fill={chart.sales} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Individual Performance</CardTitle>
              <CardDescription>
                {teamFilter === "cms" ? `CMS Sales Team · ` : ""}
                showing {sorted.length} of {data.members.length} members &middot; click a column header to sort &middot;
                total = CMS platforms + other service lines &middot; cross-sell counts the orders sourced "Cross_Sell"
              </CardDescription>
            </div>
            {isAdmin && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={toggleManage}
                aria-expanded={manageOpen}
                className="gap-1.5"
              >
                <UsersRound className="h-4 w-4" aria-hidden="true" />
                {manageOpen ? "Close manage panel" : "Manage members"}
              </Button>
            )}
          </div>

          {/* ── admin-only: add / remove members ── */}
          {isAdmin && manageOpen && (
            <div className="mt-4 space-y-3 rounded-lg border bg-accent/40 p-4">
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newName.trim() && !busy) void memberAction({ action: "add", name: newName }, "add");
                }}
              >
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="New member name — e.g. Md Rakib Hossain"
                  aria-label="New member name"
                  maxLength={80}
                  className="h-9 w-full sm:w-72"
                />
                <Button type="submit" size="sm" className="h-9 gap-1.5" disabled={!newName.trim() || !!busy}>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  {busy === "add" ? "Adding…" : "Add member"}
                </Button>
                <p className="w-full text-[11px] text-muted-foreground">
                  Added members show up instantly — zero row until the sheet has data for the name, then their real
                  target &amp; sales appear automatically.
                </p>
              </form>

              {manageError && <p className="text-xs font-medium text-rose-400">{manageError}</p>}

              {changes && (
                <div className="space-y-2">
                  {addedByAdmin.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">Added by you:</span>
                      {addedByAdmin.map((c) => (
                        <span
                          key={c.nameKey}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-xs"
                        >
                          {c.name}
                          <button
                            type="button"
                            aria-label={`Remove ${c.name} from the list again`}
                            disabled={busy === `undo-${c.nameKey}`}
                            onClick={() => void undoChange(c.nameKey, `undo-${c.nameKey}`)}
                            className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Undo2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {removedByAdmin.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">Removed (laid off / resigned):</span>
                      {removedByAdmin.map((c) => (
                        <span
                          key={c.nameKey}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-400/10 px-2.5 py-1 text-xs text-rose-300"
                        >
                          {c.name}
                          <button
                            type="button"
                            aria-label={`Restore ${c.name} to the team`}
                            disabled={busy === `undo-${c.nameKey}`}
                            onClick={() => void undoChange(c.nameKey, `undo-${c.nameKey}`)}
                            className="rounded-full p-0.5 text-rose-300/80 transition-colors hover:bg-rose-400/20 hover:text-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Undo2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                      <span className="text-[11px] text-muted-foreground">
                        hover the undo icon to bring someone back — their numbers return as-is
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent>
          {/* ── service-line totals (whole team, this month) ── */}
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { icon: TrendingUp, chip: "bg-emerald-400/10 text-emerald-300", label: "Total sales (all lines)", value: money(data.kpis.totalSales), sub: `${data.kpis.totalOrders} orders` },
              { icon: Layers, chip: "bg-sky-400/10 text-sky-300", label: "CMS platforms", value: money(data.kpis.cmsSales), sub: "WordPress · Wix · Shopify · Squarespace · Webflow" },
              { icon: Layers, chip: "bg-violet-400/10 text-violet-300", label: "Other service lines", value: money(data.kpis.otherSales), sub: "custom development & anything non-CMS" },
              { icon: Send, chip: "bg-fuchsia-400/10 text-fuchsia-300", label: "Cross-sell", value: money(data.kpis.crossSales), sub: "orders sourced \"Cross_Sell\"" },
            ].map((c) => (
              <div key={c.label} className="rounded-lg border bg-card p-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <span aria-hidden="true" className={`flex h-6 w-6 items-center justify-center rounded-md ${c.chip}`}>
                    <c.icon className="h-3.5 w-3.5" />
                  </span>
                  {c.label}
                </p>
                <p className="mt-1.5 text-xl font-bold tracking-tight tabular-nums text-foreground">{c.value}</p>
                <p className="text-[11px] text-muted-foreground">{c.sub}</p>
              </div>
            ))}
          </div>
          {/* native overflow container with sticky header — reliable clipping */}
          <div className="max-h-[560px] w-full overflow-auto rounded-md border">
            <Table className="min-w-[1240px]">
              <TableHeader className="sticky top-0 z-10 bg-card shadow-sm">
                <TableRow>
                  {head.map((h) => (
                    <TableHead
                      key={h.label}
                      aria-sort={h.key && h.key === sortKey ? (asc ? "ascending" : "descending") : undefined}
                    >
                      {h.key ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(h.key)}
                          className="inline-flex items-center gap-0.5 rounded font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {h.label}
                          <span aria-hidden="true">{h.key === sortKey ? (asc ? " ↑" : " ↓") : ""}</span>
                        </button>
                      ) : (
                        h.label
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((m) => {
                  // progress against the (CMS) target runs on CMS sales
                  const pctVal = m.target > 0 ? Math.min(Math.round((m.cmsSales / m.target) * 100), 100) : 0;
                  const over = m.target > 0 && m.cmsSales > m.target;
                  return (
                    <TableRow key={m.name} className={m.placeholder ? "opacity-70" : undefined}>
                      <TableCell className="font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          {m.name}
                          {m.name === topPerformer?.name && topPerformer.cmsSales > 0 && (
                            <Award className="h-4 w-4 text-amber-400" aria-hidden="true" />
                          )}
                          {m.placeholder && (
                            <span className="rounded-full border border-border bg-accent/60 px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                              no sheet data yet
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {m.hasTarget ? money(m.target) : "—"}
                      </TableCell>
                      <TableCell className="font-semibold tabular-nums text-emerald-400">{money(m.achievement)}</TableCell>
                      <TableCell className="tabular-nums text-sky-300">{m.cmsSales ? money(m.cmsSales) : "—"}</TableCell>
                      <TableCell className="tabular-nums text-violet-300">{m.otherSales ? money(m.otherSales) : "—"}</TableCell>
                      <TableCell className="tabular-nums text-fuchsia-300">{m.crossSales ? money(m.crossSales) : "—"}</TableCell>
                      <TableCell className="tabular-nums text-lime-400">{money(m.green)}</TableCell>
                      <TableCell className="tabular-nums text-amber-400">{money(m.yellow)}</TableCell>
                      <TableCell className="min-w-[140px]">
                        {m.hasTarget ? (
                          <div className="flex items-center gap-2">
                            <Progress value={pctVal} className="h-2 w-24" />
                            <span className="text-xs text-muted-foreground">{pctVal}%</span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground/70">no target</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {m.hasTarget ? (
                          <span className={over ? "font-medium text-emerald-400" : "text-rose-400"}>
                            {over ? "+" : "−"}
                            {money(Math.abs(m.gap)).slice(1)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="tabular-nums">{m.orders}</TableCell>
                      <TableCell className="tabular-nums">{m.queries || "—"}</TableCell>
                      <TableCell className="font-medium tabular-nums text-amber-400">
                        {m.queryRevenue ? money(m.queryRevenue) : "—"}
                      </TableCell>
                      <TableCell>
                        {m.queries ? (
                          <Badge
                            variant="outline"
                            className={
                              m.convRatio >= 0.3
                                ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                                : m.convRatio > 0
                                  ? "border-amber-400/25 bg-amber-400/10 text-amber-300"
                                  : "border-border bg-accent/60 text-muted-foreground"
                            }
                          >
                            {pct(m.convRatio)}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      {isAdmin && (
                        <TableCell className="w-10">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-rose-400"
                            aria-label={`Remove ${m.name} — laid off or resigned`}
                            title={`Remove ${m.name} (their orders stop counting)`}
                            disabled={busy === `row-${m.name}`}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Remove ${m.name} from the member list?\n\nTheir rows disappear from the dashboard and their orders stop counting. You can restore them anytime from Manage members.`
                                )
                              ) {
                                void memberAction({ action: "remove", name: m.name }, `row-${m.name}`);
                              }
                            }}
                          >
                            <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* ── Monthly history — the dashboard's own database, one snapshot per month ── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-5 w-5 text-primary" aria-hidden="true" />
            Monthly History
          </CardTitle>
          <CardDescription>
            Every month is snapshotted automatically on each sheet sync and stored in the app database —
            when the sheet moves to the next month, the finished month stays here with its full
            per-member breakdown (no manual dashboard sheet needed)
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {histError && <p className="text-xs font-medium text-rose-400">{histError}</p>}

          {/* month picker */}
          {months === null && !histError && <p className="text-sm text-muted-foreground">Loading stored months…</p>}
          {months !== null && months.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No month stored yet — the first snapshot lands as soon as the sheet data syncs.
            </p>
          )}
          {months !== null && months.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {months.map((mo) => (
                <button
                  key={mo.monthKey}
                  type="button"
                  onClick={() => setSelMonth(mo.monthKey)}
                  aria-pressed={mo.monthKey === selMonth}
                  className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
                    mo.monthKey === selMonth
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-primary"
                  }`}
                >
                  {mo.monthLabel || mo.monthKey}
                  <span className="tabular-nums opacity-80">{money(mo.totalSales)}</span>
                </button>
              ))}
            </div>
          )}

          {/* selected month */}
          {histLoading && <p className="text-sm text-muted-foreground">Loading {selMonth}…</p>}
          {!histLoading && monthDetail && (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                {[
                  { label: "Total sales", value: money(monthDetail.totalSales), cls: "text-emerald-400" },
                  { label: "CMS platforms", value: money(monthDetail.cmsSales), cls: "text-sky-300" },
                  { label: "Other lines", value: money(monthDetail.otherSales), cls: "text-violet-300" },
                  { label: "Cross-sell", value: money(monthDetail.crossSales), cls: "text-fuchsia-300" },
                  { label: "Orders", value: String(monthDetail.ordersCount), cls: "text-foreground" },
                ].map((c) => (
                  <div key={c.label} className="rounded-lg border bg-card p-3">
                    <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
                    <p className={`mt-1 text-lg font-bold tabular-nums ${c.cls}`}>{c.value}</p>
                  </div>
                ))}
              </div>
              <div className="w-full overflow-x-auto rounded-md border">
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow className="bg-muted/60">
                      <TableHead>Member</TableHead>
                      <TableHead>Target</TableHead>
                      <TableHead>Total Sales</TableHead>
                      <TableHead>CMS Sales</TableHead>
                      <TableHead>Others</TableHead>
                      <TableHead>Cross-sell</TableHead>
                      <TableHead>Gap (CMS)</TableHead>
                      <TableHead>Orders</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {monthDetail.members.map((m) => {
                      const over = m.hasTarget && m.cmsSales > m.target;
                      return (
                        <TableRow key={m.name}>
                          <TableCell className="font-medium">{m.name}</TableCell>
                          <TableCell className="tabular-nums text-muted-foreground">
                            {m.hasTarget ? money(m.target) : "—"}
                          </TableCell>
                          <TableCell className="font-semibold tabular-nums text-emerald-400">
                            {money(m.totalSales)}
                          </TableCell>
                          <TableCell className="tabular-nums text-sky-300">{m.cmsSales ? money(m.cmsSales) : "—"}</TableCell>
                          <TableCell className="tabular-nums text-violet-300">{m.otherSales ? money(m.otherSales) : "—"}</TableCell>
                          <TableCell className="tabular-nums text-fuchsia-300">{m.crossSales ? money(m.crossSales) : "—"}</TableCell>
                          <TableCell>
                            {m.hasTarget ? (
                              <span className={over ? "font-medium text-emerald-400" : "text-rose-400"}>
                                {over ? "+" : "−"}
                                {money(Math.abs(m.gap)).slice(1)}
                              </span>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell className="tabular-nums">{m.orders}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
