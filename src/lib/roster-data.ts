/**
 * Shared roster data access — the single source chain used by BOTH
 * GET /api/roster (render) and POST /api/roster/shift (rule validation).
 *
 * Chain (never fails empty):
 *   1. live published sheet        — fresh fetch, cached on this instance
 *   2. last good payload (memory)  — when the live fetch fails
 *   3. bundled snapshot            — JSON file committed with the repo
 *
 * Admin-assigned shifts live in RosterShiftOverride and are merged on top of
 * every fresh read, so rule checks see exactly what the UI sees.
 */
import { ALL_SHIFTS, buildRoster, type GridPayload, type RosterShift, type ShiftOverride } from "@/lib/roster";
import { db, ensureSchema } from "@/lib/db";
import snapshotFile from "@/lib/roster-snapshot.json";

const PUB_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vQNrV-Gmrp3yCV8PPtI13BLY0P3748ce_dGz_BI0LEWZPYIXGdBFs73-FYI2HiuaoGLxjDlU7jBj0wb/pubhtml?gid=1791838047&single=true";

/** last good grid on this server instance (survives between requests) */
const lastGood: { grid: GridPayload | null; syncedAt: string } =
  (globalThis as { __rosterCache?: { grid: GridPayload | null; syncedAt: string } }).__rosterCache ?? {
    grid: null,
    syncedAt: "",
  };
(globalThis as { __rosterCache?: { grid: GridPayload | null; syncedAt: string } }).__rosterCache = lastGood;

/** The published HTML embeds the grid JSON base64-encoded inside quotes. */
function extractGrid(html: string): GridPayload | null {
  const blobRe = /"([A-Za-z0-9+/=]{500,})"/g;
  let m: RegExpExecArray | null;
  while ((m = blobRe.exec(html)) !== null) {
    try {
      const decoded = Buffer.from(m[1], "base64").toString("utf8");
      if (!decoded.includes('"index_"')) continue;
      const parsed = JSON.parse(decoded) as GridPayload;
      if (Array.isArray(parsed) && Array.isArray(parsed[0]?.data) && parsed[0].data.length > 0) {
        return parsed;
      }
    } catch {
      /* blob is not the grid payload — keep scanning */
    }
  }
  return null;
}

async function fetchLiveGrid(): Promise<GridPayload | null> {
  try {
    const res = await fetch(PUB_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; WebGeniusDashboard/1.0)" },
    });
    if (!res.ok) return null;
    const html = await res.text();
    return extractGrid(html);
  } catch {
    return null;
  }
}

/**
 * Admin-assigned shifts (RosterShiftOverride) applied on top of every fresh
 * sheet sync. A DB hiccup must never take the roster down — worst case the
 * shifts fall back to the sheet pins / auto-assign.
 */
export async function loadShiftOverrides(): Promise<ShiftOverride[]> {
  try {
    await ensureSchema();
    const rows = await db.rosterShiftOverride.findMany({
      select: { stationKey: true, memberName: true, shift: true },
    });
    return rows
      .map((r) => ({
        stationKey: r.stationKey,
        memberName: r.memberName,
        shift: r.shift as RosterShift,
      }))
      .filter((o) => ALL_SHIFTS.includes(o.shift));
  } catch (e) {
    console.error("roster: shift overrides unavailable:", e);
    return [];
  }
}

export interface RosterSource {
  grid: GridPayload | null;
  source: "sheet" | "memory" | "snapshot";
  syncedAt: string;
  error?: string;
}

/** live fetch → instance memory → bundled snapshot, with sync timestamps. */
export async function getRosterGrid(): Promise<RosterSource> {
  const grid = await fetchLiveGrid();
  if (grid) {
    const syncedAt = new Date().toISOString();
    lastGood.grid = grid;
    lastGood.syncedAt = syncedAt;
    return { grid, source: "sheet", syncedAt };
  }
  if (lastGood.grid) {
    return {
      grid: lastGood.grid,
      source: "memory",
      syncedAt: lastGood.syncedAt,
      error: "Live fetch failed — showing the last synced copy.",
    };
  }
  const snapGrid = (snapshotFile as { grid?: GridPayload; capturedAt?: string }).grid;
  if (snapGrid) {
    return {
      grid: snapGrid,
      source: "snapshot",
      syncedAt: (snapshotFile as { capturedAt?: string }).capturedAt ?? "",
      error: "Live fetch failed — showing a bundled snapshot of the roster.",
    };
  }
  return { grid: null, source: "snapshot", syncedAt: "", error: "Roster sheet is unreachable and no cached copy exists." };
}

/**
 * The fully computed roster (overrides merged in) from the best available
 * source. `null` grid → empty stations; callers decide how to degrade.
 */
export async function getComputedRoster(): Promise<{
  stations: ReturnType<typeof buildRoster>["stations"];
  stats: ReturnType<typeof buildRoster>["stats"];
  overrides: ShiftOverride[];
  source: RosterSource;
}> {
  const source = await getRosterGrid();
  const overrides = await loadShiftOverrides();
  const { stations, stats } = buildRoster(source.grid, overrides);
  return { stations, stats, overrides, source };
}
