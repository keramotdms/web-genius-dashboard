import { NextResponse } from "next/server";
import { loadDashboardData } from "@/lib/orders-store";
import { aiConfigured, geminiText } from "@/lib/gemini";
import type { DashboardData } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Whole-dollar USD with thousands separators — float sums like
 *  32615.330000000005 must never reach the reader (AI prompt or fallback). */
const usd = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;

export async function POST() {
  // Anchor the whole AI budget at request start: every attempt (Gemini direct
  // AND the OpenRouter fallback) is clamped against this deadline, so the
  // response always lands well inside Vercel's 60s function window.
  const startedAt = Date.now();
  try {
    const data = await loadDashboardData();
    const k = data.kpis;
    const topMembers = data.members.filter((m) => m.cmsSales > 0).slice(0, 5);
    const serviceSplit = Object.entries(k.byService)
      .sort((a, b) => b[1] - a[1])
      .map(([p, v]) => `${p}: ${usd(v)}`)
      .join(", ");
    const sourceSplit = Object.entries(k.bySource)
      .sort((a, b) => b[1] - a[1])
      .map(([p, v]) => `${p}: ${usd(v)}`)
      .join(", ");

    const summary = `You are a sales performance analyst for a web development agency (Fiverr-based team selling WordPress/Wix/Shopify website services). Analyze this ${k.monthLabel} snapshot and return EXACTLY 6 insights as plain text bullet lines, each starting with "- ". Rules: each bullet must contain a concrete number from the data; write in a direct, coach-like tone; order them from most to least important; no markdown headers; each bullet max 2 sentences.

DATA:
Month: ${k.monthLabel}
Month target (this is the CMS target — the team's per-member CMS targets): ${usd(k.monthTarget)}
CMS achievement: ${usd(k.achievement)} (${k.achievementPct}% of target)
Away from target: ${usd(k.awayFromTarget)}
All service lines combined: ${usd(k.totalSales)} (CMS + everything else)
CMS vs others split: CMS ${usd(k.cmsSales)}, other service lines ${usd(k.otherSales)}, cross-sell ${usd(k.crossSales)}
Green (fresh) CMS sales: ${usd(k.cmsGreen)}; Yellow (repeat) CMS sales: ${usd(k.cmsYellow)}
Daily average CMS sales: ${usd(k.dailyAvgCms)} vs fixed daily target ${usd(k.fixedDailyTarget)} (all-lines daily average ${usd(k.dailyAvgSales)})
CMS orders: ${k.cmsOrders} total, ${k.cmsDelivered} delivered, ${k.cmsWip} WIP (all lines ${k.totalOrders})
Query funnel: ${data.funnel.queries} queries handled, ${data.funnel.converted} converted (${Math.round(data.funnel.convRate * 100)}% conversion rate), ${usd(k.cmsQueryRevenue)} CMS sales came from Conversion/Query rows and ${usd(k.cmsBriefRevenue)} from Brief/Invitation rows
Platform split (CMS): ${serviceSplit}
Source split (CMS): ${sourceSplit}
Top members (by CMS sales): ${topMembers.map((m) => `${m.name} CMS ${usd(m.cmsSales)} (all lines ${usd(m.achievement)}, ${m.orders} orders, ${m.queries} queries, ${m.converted} converted)`).join("; ") || "none yet"}
Days into month covered by data: ${data.daily.length}`;

    // The AI chain (Gemini direct → OpenRouter fallback) must ALWAYS fit
    // inside the function window: per-attempt 20s, total deadline 52s, and a
    // total failure degrades to the deterministic insights below — the button
    // returns fast and never times out. If the data load already ate most of
    // the window, skip the AI chain entirely: a 9s crumb attempt can never
    // finish (Gemini needs 10–20s), so spend the time on the fallback instead.
    const AI_DEADLINE = startedAt + 52_000;
    let aiError = "";
    if (aiConfigured() && AI_DEADLINE - Date.now() >= 15_000) {
      try {
        const text = await geminiText(
          "You are a sharp, encouraging sales analyst. You output only the requested bullet lines.",
          summary,
          // 4096, not 800: Gemini 3.x flash models think before answering and
          // the thinking tokens come out of maxOutputTokens — with 800 the
          // answer was truncated to a single 70-char bullet.
          { temperature: 0.4, maxOutputTokens: 4096, timeoutMs: 20_000, deadlineMs: AI_DEADLINE },
        );
        // Reasoning models can prepend meta chatter ("? Yes. Max 2 sentences?
        // Yes.") — keep only bullet lines. Fewer than 3 usable bullets means
        // the output is degraded; the deterministic insights are better.
        const bullets = text
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => l.startsWith("- ") && l.length > 15);
        if (bullets.length >= 3) {
          return NextResponse.json({ ok: true, insights: bullets.join("\n"), mode: "ai" });
        }
        aiError = `AI output unusable (${bullets.length}/6 bullets, ${text.length} chars) — using stats mode`;
        console.error("AI insights degraded:", aiError);
      } catch (e) {
        aiError = (e as Error).message.slice(0, 300);
        console.error("AI insights failed, using rule-based fallback:", e);
      }
    } else if (aiConfigured()) {
      aiError = `AI skipped — data load took ${((Date.now() - startedAt) / 1000).toFixed(1)}s of the 52s AI budget`;
    }
    // No API key or AI call failed — deterministic insights so the
    // button always returns something useful. aiError surfaces WHY the AI
    // path failed (region block / daily cap / provider outage) for diagnosis
    // without ever exposing key material.
    return NextResponse.json({ ok: true, insights: ruleBasedInsights(data), mode: "stats", aiError: aiError || undefined });
  } catch (e) {
    console.error("POST /api/insights failed:", e);
    return NextResponse.json({ ok: false, error: "AI insights are unavailable right now. Please try again." }, { status: 502 });
  }
}

/** Deterministic, number-driven insights computed from the same snapshot. */
function ruleBasedInsights(data: DashboardData): string {
  const k = data.kpis;
  const pct = k.achievementPct;
  const dayPct = data.daily.length ? (data.daily.length / 30) * 100 : 0;
  const behind = pct < dayPct;
  const pace = behind ? "behind" : "ahead of";
  const conv = Math.round(data.funnel.convRate * 100);
  const top = [...data.members].filter((m) => m.cmsSales > 0).sort((a, b) => b.cmsSales - a.cmsSales)[0];
  const topSource = Object.entries(k.bySource).sort((a, b) => b[1] - a[1])[0];
  const topPlatform = Object.entries(k.byService).sort((a, b) => b[1] - a[1])[0];
  const lowPerformers = data.members.filter((m) => m.target > 0 && m.cmsSales / m.target < 0.2).length;

  const lines = [
    `- Pace check: ${usd(k.achievement)} CMS achieved (${pct}% of the ${usd(k.monthTarget)} CMS target) with ${data.daily.length} days of data — you are ${pace} the linear pace${behind ? `, and ${usd(k.awayFromTarget)} still to go.` : ". Keep the rhythm."} All service lines together: ${usd(k.totalSales)}.`,
    `- Daily discipline: averaging ${usd(k.dailyAvgCms)}/day in CMS sales vs the fixed ${usd(k.fixedDailyTarget)}/day target — ${k.dailyAvgCms >= k.fixedDailyTarget ? "target met, protect this streak" : `need ${usd(k.fixedDailyTarget - k.dailyAvgCms)} more per day to stay on track`}.`,
    `- Query engine: ${data.funnel.queries} queries handled, ${data.funnel.converted} converted (${conv}%), bringing ${usd(k.cmsQueryRevenue)} from Conversion/Query CMS rows — ${conv >= 20 ? "conversion is healthy, push query volume" : "conversion needs attention: follow up stalled briefs"}.`,
    `- Brief channel: ${usd(k.cmsBriefRevenue)} came from Brief/Invitation CMS rows — ${k.cmsBriefRevenue > 0 ? "worth nurturing, it converts warm clients" : "untapped so far this month"}.`,
    top
      ? `- Top CMS seller: ${top.name} leads with ${usd(top.cmsSales)} in CMS (all lines ${usd(top.achievement)}, ${top.orders} orders, ${top.queries} queries) — share their follow-up playbook with the team.`
      : `- No member sales recorded yet — kick off outreach today.`,
    `- Concentration risk: ${topSource ? `top source is ${topSource[0]} (${usd(topSource[1])})` : "no source data"} and ${topPlatform ? `top platform is ${topPlatform[0]} (${usd(topPlatform[1])})` : "no platform data"}${lowPerformers ? `; ${lowPerformers} member(s) are below 20% of target — pair them with stronger closers.` : "."}`,
  ];
  return lines.filter(Boolean).join("\n");
}
