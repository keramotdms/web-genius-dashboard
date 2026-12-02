"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/hooks/use-toast";
import type { DashboardData } from "@/lib/types";
import { useTheme } from "@/hooks/use-theme";
import { getChartColors, getChartUI, money, pct, shortDate } from "@/components/dashboard/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, RefreshCw, TrendingUp } from "lucide-react";

interface Props {
  data: DashboardData;
}

export default function Overview({ data }: Props) {
  const k = data.kpis;
  const { theme } = useTheme();
  const chart = getChartUI(theme);
  const [insights, setInsights] = useState("");
  const [loadingInsights, setLoadingInsights] = useState(false);
  const autoTriggered = useRef(false);

  const generateInsights = async () => {
    setLoadingInsights(true);
    try {
      const res = await fetch("/api/insights", { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Failed");
      setInsights(json.insights);
    } catch (e) {
      toast({
        title: "AI insights unavailable",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setLoadingInsights(false);
    }
  };

  useEffect(() => {
    if (!autoTriggered.current && data.orders.length >= 0) {
      autoTriggered.current = true;
      generateInsights();
    }
  }, []);

  const dailyData = data.daily.map((d) => ({
    date: shortDate(d.date),
    CMS: d.cms,
    Target: d.target,
  }));

  // the Overview is a CMS dashboard — both charts are built from CMS orders
  // only (kpis.byService/bySource are CMS-order aggregates)
  const serviceData = Object.entries(k.byService)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name, value: Math.round(value * 10) / 10 }));

  // donut centre total + slice palette — amber (the accent) leads, so the
  // biggest revenue slice is always the leader colour
  const platformTotal = Math.round(serviceData.reduce((s, d) => s + d.value, 0) * 10) / 10;
  const pieColors = getChartColors(theme);

  const sourceData = Object.entries(k.bySource)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name, value: Math.round(value * 10) / 10 }));

  // ── Projects in Work (CMS platforms) ─────────────────────────────────────
  // "In work" = any order status NOT in the excluded list below. Add new
  // statuses to this list as the sheet evolves (matching is case-insensitive).
  const IN_WORK_EXCLUDED_STATUSES = ["delivered", "cancelled", "c_forward_sales", "nra"];
  const CMS_PLATFORMS = ["wordpress", "wix", "shopify", "squarespace", "webflow"];
  const CMS_DISPLAY: Record<string, string> = {
    wordpress: "WordPress",
    wix: "Wix",
    shopify: "Shopify",
    squarespace: "Squarespace",
    webflow: "Webflow",
  };
  const normText = (s: string) => String(s ?? "").trim().toLowerCase();

  const inWorkOrders = data.orders.filter((o) => {
    const st = normText(o.status);
    return st !== "" && !IN_WORK_EXCLUDED_STATUSES.includes(st);
  });

  // ONLY these two teams are ever shown — "nothing else" per the manager.
  // Any other department value in the sheet ("STA_Team_Old", blanks, future
  // extra rows) is ignored by this widget entirely.
  const CMS_TEAMS: Array<{ key: string; display: string }> = [
    { key: "saa_team", display: "SAA_Team" },
    { key: "sta_team", display: "STA_Team" },
  ];

  const cmsInWorkTeams = data.orders.filter((o) => {
    const st = normText(o.status);
    return (
      st !== "" &&
      !IN_WORK_EXCLUDED_STATUSES.includes(st) &&
      CMS_PLATFORMS.includes(normText(o.service)) &&
      CMS_TEAMS.some((t) => t.key === normText(o.department))
    );
  });
  const cmsInWork = cmsInWorkTeams; // widget counts ONLY the two teams above

  // exactly two rows, fixed order — SAA_Team then STA_Team
  const teamRows = CMS_TEAMS.map((t) => ({
    display: t.display,
    count: cmsInWork.filter((o) => normText(o.department) === t.key).length,
  }));

  const platformCounts = [...new Set(cmsInWork.map((o) => normText(o.service)))]
    .map((p) => ({
      display: CMS_DISPLAY[p] ?? p,
      count: cmsInWork.filter((o) => normText(o.service) === p).length,
    }))
    .sort((a, b) => b.count - a.count);

  const insightLines = insights
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const achievementPct = Math.min(Math.round(k.achievementPct), 100);
  const behind = k.awayFromTarget > 0;
  return (
    <div className="space-y-6">
      {/* ── Anchor metric — the one dominant element of the view ──────────
         The month target is a CMS target, so the anchor tracks CMS
         achievement: a big tabular figure against the target, one honest
         delta and a slim progress rule. Everything else below stays quiet. */}
      <section
        aria-label="Month CMS achievement"
        className="panel rounded-xl border bg-card px-5 py-5 sm:px-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-muted-foreground">
              {k.monthLabel} CMS achievement
            </p>
            <p className="mt-1 font-mono text-5xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
              {money(k.achievement)}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">{k.achievementPct}%</span> of the{" "}
              <span className="tabular-nums">{money(k.monthTarget)}</span> CMS target —{" "}
              <span className={behind ? "text-amber-300" : "text-emerald-300"}>
                {behind ? `${money(k.awayFromTarget)} still to go` : "target beaten"}
              </span>
              {" "}· all service lines {money(k.totalSales)}
            </p>
          </div>
          <div className="flex w-full max-w-64 grow basis-48 flex-col gap-2">
            <Progress value={achievementPct} className="h-1.5" aria-label={`${k.achievementPct}% of CMS month target`} />
            <p className="text-xs text-muted-foreground">
              {achievementPct}% of CMS target · daily pace {money(k.dailyAvgCms)} vs {money(k.fixedDailyTarget)}
            </p>
          </div>
        </div>
      </section>

      {/* ── Supporting ledger strip — quiet stats on hairlines, no tiles ──
         One row covers CMS orders, fresh/repeat CMS sales, the query funnel
         and the two CMS revenue channels — nothing repeated from the anchor
         above. Every figure is CMS-only: the Overview is a CMS dashboard. */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
        {[
          {
            label: "CMS orders this month",
            value: String(k.cmsOrders),
            sub: `${k.cmsDelivered} delivered · ${k.cmsWip} in progress`,
            dot: "bg-chart-3",
          },
          {
            label: "Green (fresh) sales",
            value: money(k.cmsGreen),
            sub: "brand-new clients · CMS orders",
            dot: "bg-emerald-400",
          },
          {
            label: "Repeat orders",
            value: money(k.cmsYellow),
            sub: "yellow sales · CMS orders",
            dot: "bg-amber-400",
          },
          {
            label: "Queries handled",
            value: String(data.funnel.queries),
            sub: `${data.funnel.converted} converted (${pct(data.funnel.convRate)})`,
            dot: "bg-sky-400",
          },
          {
            label: "Query-sourced sales",
            value: money(k.cmsQueryRevenue),
            sub: `${k.cmsQueryOrders} CMS orders via Conversion/Query`,
            dot: "bg-sky-400",
          },
          {
            label: "Brief-sourced sales",
            value: money(k.cmsBriefRevenue),
            sub: `${k.cmsBriefOrders} CMS orders via Brief/Invitation`,
            dot: "bg-sky-400",
          },
        ].map((c) => (
          <div key={c.label} className="bg-card px-5 py-4">
            <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${c.dot}`} />
              {c.label}
            </p>
            <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight tabular-nums text-foreground">
              {c.value}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">{c.sub}</p>
          </div>
        ))}
      </div>

      {/* Projects in Work — CMS platforms, split by team (flat rows on hairlines, no boxes in boxes) */}
      <Card className="rounded-xl">
        <CardHeader className="pb-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Projects in Work (CMS)</CardTitle>
              <CardDescription>
                CMS-platform orders currently being worked on — excluding Delivered, Cancelled &amp; C_Forward_Sales
              </CardDescription>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-bold tracking-tight tabular-nums text-primary">{cmsInWork.length}</span>
              <span className="text-sm text-muted-foreground">/ {inWorkOrders.length} active</span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-1">
          {/* team split — exactly SAA_Team and STA_Team, nothing else */}
          <div className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2">
            {teamRows.map((t) => (
              <div key={t.display} className="bg-card px-5 py-4">
                <p className="text-xs font-medium text-muted-foreground">{t.display}</p>
                <p
                  className={`mt-1 text-3xl font-bold tracking-tight tabular-nums ${
                    t.count ? "text-foreground" : "text-foreground/20"
                  }`}
                >
                  {t.count}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t.count === 1 ? "project in work" : "projects in work"}
                </p>
              </div>
            ))}
            {!teamRows.length && (
              <p className="bg-card px-5 py-4 text-sm text-muted-foreground">No teams found in the sheet yet</p>
            )}
          </div>
          {/* platform breakdown chips */}
          {platformCounts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">By platform</span>
              {platformCounts.map((p) => (
                <Badge
                  key={p.display}
                  variant="outline"
                  className="border-border bg-accent text-accent-foreground"
                >
                  {p.display} ({p.count})
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* charts row — the subject reads in amber (the accent), context stays steel;
          values sit on the chart itself, hover only adds detail */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Daily CMS Sales vs Target</CardTitle>
            <CardDescription>CMS-platform sales against the sheet's daily target</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {dailyData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={dailyData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={chart.sales} stopOpacity={0.3} />
                      <stop offset="100%" stopColor={chart.sales} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: chart.tick }} axisLine={{ stroke: chart.grid }} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} width={44} />
                  <Tooltip
                    cursor={{ stroke: chart.targetLine, strokeDasharray: "4 4" }}
                    formatter={(v: number) => money(v)}
                    contentStyle={chart.tooltip}
                    labelStyle={{ color: chart.tickStrong }}
                  />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="CMS"
                    stroke={chart.sales}
                    strokeWidth={2}
                    fill="url(#salesFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="Target"
                    stroke={chart.targetLine}
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    fill="transparent"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                <TrendingUp className="h-6 w-6 text-foreground/20" aria-hidden="true" />
                No daily data in the sheet yet
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Revenue by Platform</CardTitle>
            <CardDescription>
              CMS platforms only — each slice is a platform&apos;s share of CMS revenue, the leader carries the accent
            </CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {serviceData.length ? (
              <div className="flex h-full flex-col">
                <div className="relative min-h-0 flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={serviceData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius="62%"
                        outerRadius="90%"
                        paddingAngle={2}
                        startAngle={90}
                        endAngle={-270}
                      >
                        {serviceData.map((entry, i) => (
                          <Cell key={entry.name} fill={pieColors[i % pieColors.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(v: number) => money(v)}
                        contentStyle={chart.tooltip}
                        labelStyle={{ color: chart.tickStrong }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  {/* donut centre — the month&apos;s CMS revenue total */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <p className="text-[11px] uppercase tracking-widest text-muted-foreground">Total</p>
                    <p className="font-mono text-xl font-semibold tabular-nums text-foreground">
                      {money(platformTotal)}
                    </p>
                  </div>
                </div>
                {/* slice legend — one quiet row per platform: colour, name, value, share */}
                <ul className="space-y-1">
                  {serviceData.map((d, i) => (
                    <li key={d.name} className="flex items-center gap-2 text-xs">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: pieColors[i % pieColors.length] }}
                      />
                      <span className="text-muted-foreground">{d.name}</span>
                      <span className="ml-auto font-mono tabular-nums text-foreground">{money(d.value)}</span>
                      <span className="w-9 text-right font-mono tabular-nums text-muted-foreground">
                        {platformTotal ? `${Math.round((d.value / platformTotal) * 100)}%` : "0%"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                <TrendingUp className="h-6 w-6 text-foreground/20" aria-hidden="true" />
                No platform revenue recorded yet
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Revenue by Order Source</CardTitle>
            <CardDescription>Which channels bring CMS sales</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sourceData} layout="vertical" margin={{ top: 0, right: 56, left: 30, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                <XAxis type="number" tick={{ fontSize: 11, fill: chart.tick }} axisLine={false} tickLine={false} />
                <YAxis dataKey="name" type="category" width={110} tick={{ fontSize: 11, fill: chart.tickStrong }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: chart.cursor }} formatter={(v: number) => money(v)} contentStyle={chart.tooltip} labelStyle={{ color: chart.tickStrong }} />
                <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18}>
                  {sourceData.map((_, i) => (
                    <Cell key={i} fill={i === 0 ? chart.sales : chart.barRest} />
                  ))}
                  <LabelList
                    dataKey="value"
                    position="right"
                    formatter={(v: number) => money(v)}
                    style={{ fill: chart.tick, fontSize: 11, fontFamily: "var(--font-geist-mono)" }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* AI Insights — the product's one spotlight surface: AI speaks from ink, with a quiet amber wash */}
        <Card className="spotlight relative overflow-hidden border-primary/20 text-foreground lg:col-span-2">
          <CardHeader className="relative">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <Activity className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <CardTitle className="text-base text-foreground">AI Insights</CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Auto-generated analysis of {k.monthLabel} performance
                  </CardDescription>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={generateInsights}
                disabled={loadingInsights}
                className="shrink-0 border-border/70 bg-transparent text-foreground/90 hover:bg-accent/60 hover:text-foreground"
              >
                <RefreshCw className={`mr-1 h-4 w-4 ${loadingInsights ? "animate-spin" : ""}`} />
                Regenerate
              </Button>
            </div>
          </CardHeader>
          <CardContent className="relative">
            {loadingInsights ? (
              <div className="space-y-2.5">
                <p className="flex items-center gap-2 text-sm text-primary">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" /> AI is analyzing your sales data…
                </p>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-4 w-full" />
                ))}
              </div>
            ) : insightLines.length ? (
              <ul className="space-y-2.5">
                {insightLines.map((line, i) => (
                  <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-foreground/85">
                    <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
                    {line.replace(/^[-•*]\s*/, "")}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                Click <span className="font-medium text-primary">Regenerate</span> to get a fresh AI analysis of
                your target progress, top members and platform mix.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
