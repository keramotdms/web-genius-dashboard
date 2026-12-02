/**
 * Station-Wise Shift Roster — parser + auto-assign engine.
 *
 * Source of truth: the dashboard DATABASE (RosterStation / RosterMember /
 * RosterProfile — see roster-data.ts). The original roster sheet was only
 * used once to seed those tables; the engine below never talks to a sheet.
 *
 * The legacy sheet-grid parser (parseStations) is kept for two jobs:
 * seeding the database from a captured grid and the engine test fixtures.
 *
 * Legacy grid layout (col indexes are 0-based, matching the sheet):
 *   Elite Station   → members col 0, profile col 1, CMS col 2, station col 3
 *   Next-Up Station → members col 5, profile col 6, CMS col 7, station col 8
 * Members lived in ONE cell, newline separated, optionally tagged with a
 * pinned shift: "Md. Keramot Ali (Night)\nJubeyar". Those pins are now the
 * RosterMember.shift column ("" = auto-assign). Profiles carry an optional
 * bracket tag: "zerobyte_ [RDP]".
 */

export type RosterShift = "Morning" | "Evening" | "Night";

export const ALL_SHIFTS: RosterShift[] = ["Morning", "Evening", "Night"];
const FEMALE_SHIFTS: RosterShift[] = ["Morning", "Evening"];

/** Names matched here get Morning/Evening only (female team members). */
export const FEMALE_KEYWORDS = [
  "kaniz",
  "fatema",
  "srabonti",
  "diba",
  "tashiba",
  "sharna",
  "cathrina",
  "sanjida",
  "autri",
];

export function isFemaleName(name: string): boolean {
  const lower = (name || "").toLowerCase();
  return FEMALE_KEYWORDS.some((kw) => lower.includes(kw));
}

export interface RawMemberEntry {
  /** database id (RosterMember.id) — set by the DB loader, absent in grid parsing */
  id?: string;
  name: string;
  /** pinned shift (originally the sheet pin "Name (Night)", now RosterMember.shift) */
  persistedShift: RosterShift | null;
  /** shift pinned from the dashboard by an admin (RosterShiftOverride) — beats the pinned shift */
  adminShift?: RosterShift;
}

export interface RawProfileEntry {
  /** database id (RosterProfile.id) — set by the DB loader, absent in grid parsing */
  id?: string;
  profile: string;
  tag: string;
}

export interface RosterProfile extends RawProfileEntry {
  cms: string;
}

/* ------------------------------------------------------------------ */
/* Admin shift overrides (dashboard-assigned)                          */
/* ------------------------------------------------------------------ */

/** One admin-assigned shift, stored in RosterShiftOverride. */
export interface ShiftOverride {
  /** "Elite Station::Station - 1" — station names are stable across syncs */
  stationKey: string;
  memberName: string;
  shift: RosterShift;
}

/** Stable key for a station — sheet row indexes shift, names don't. */
export function stationKeyOf(group: string, stationName: string): string {
  return `${group}::${stationName}`;
}

/**
 * Pin admin-assigned shifts onto freshly parsed stations BEFORE auto-
 * assignment, so the engine treats them exactly like sheet pins and the
 * auto-fill still covers the remaining open shifts. The sheet's own pin
 * ("Name (Night)") stays untouched on persistedShift — the dashboard pin
 * is kept separately on adminShift, so the UI can show "sheet-e chilo: …"
 * and offer a revert. computeRoster prefers adminShift over persistedShift.
 * Must run on fresh parseStations() output — never re-apply to already-
 * overridden stations.
 */
export function applyShiftOverrides(
  stations: ParsedStation[],
  overrides: ShiftOverride[]
): ParsedStation[] {
  if (!overrides.length) return stations;
  const byKey = new Map(
    overrides.map((o) => [`${o.stationKey}::${o.memberName}`, o.shift] as const)
  );
  return stations.map((st) => {
    const sk = `${st.group}::${st.stationName}`;
    let changed = false;
    const members = st.members.map((m) => {
      const ov = byKey.get(`${sk}::${m.name}`);
      if (ov !== undefined && ov !== m.adminShift) {
        changed = true;
        return { ...m, adminShift: ov };
      }
      return m;
    });
    return changed ? { ...st, members } : st;
  });
}

/** One station as stored in the database — no computed fields yet. */
export interface ParsedStation {
  id: string;
  group: string;
  stationName: string;
  /** sort position within the group (was the sheet row index) */
  rowIndex: number;
  /** kept for interface compatibility; same as rowIndex since the DB source */
  lastRowIndex: number;
  members: RawMemberEntry[];
  profiles: RosterProfile[];
}

/** Station after shift assignment — what the UI renders. */
export interface RosterMember {
  /** database id (RosterMember.id) — used by the manage API */
  id?: string;
  name: string;
  key: string;
  isFemale: boolean;
  shift: RosterShift;
  persistedShift: RosterShift | null;
  /** set when a dashboard admin assigned this shift (survives roster edits) */
  adminShift?: RosterShift | null;
}

export interface RosterStation extends ParsedStation {
  assignedMembers: RosterMember[];
  memberCount: number;
  missingShifts: RosterShift[];
  /** shifts held by 2+ members in this station — breaks the 3×3 rule */
  duplicateShifts: RosterShift[];
  isRuleValid: boolean;
  /** how many profiles the station has — filled even when names are stripped */
  profileCount?: number;
}

export interface RosterStats {
  totalStations: number;
  totalMembers: number;
  morning: number;
  evening: number;
  night: number;
}

export interface RosterApiResponse {
  ok: boolean;
  syncedAt: string;
  /** "database" — the roster lives in RosterStation/RosterMember/RosterProfile */
  source: "database";
  /** always false for the DB source; kept so the UI contract stays stable */
  stale: boolean;
  error?: string;
  /** server-confirmed admin state — drives the shift-assign controls */
  isAdmin: boolean;
  stations: RosterStation[];
  stats: RosterStats;
}

/* ------------------------------------------------------------------ */
/* Raw grid payload shape (Google published-sheet JSON)                */
/* ------------------------------------------------------------------ */

export type GridCell = string | number | null | undefined;

export interface GridRow {
  index_: number;
  row: GridCell[];
}

export interface GridSheet {
  data: GridRow[];
}

export type GridPayload = GridSheet[];

/** Cells are strings on the sheet; numbers/nulls render as empty text. */
function sval(v: GridCell): string {
  return typeof v === "string" ? v : "";
}

/** "Name (Night)" → persisted shift; plain text → null. */
export function parseMemberEntry(raw: string): RawMemberEntry {
  const trimmed = (raw || "").trim();
  const match = trimmed.match(/^(.*?)\s*\((Morning|Evening|Night)\)$/i);
  if (match) {
    const shiftCap = match[2].charAt(0).toUpperCase() + match[2].slice(1).toLowerCase();
    return { name: match[1].trim(), persistedShift: shiftCap as RosterShift };
  }
  return { name: trimmed, persistedShift: null };
}

export function formatMemberEntry(name: string, shift: RosterShift | null): string {
  return shift ? `${name} (${shift})` : name;
}

/** "zerobyte_ [RDP]" → tag; plain text → no tag. */
export function parseProfileEntry(raw: string): RawProfileEntry {
  const trimmed = (raw || "").trim();
  const match = trimmed.match(/^(.*?)\s*\[([^\]]+)\]$/);
  if (match) {
    return { profile: match[1].trim(), tag: match[2].trim() };
  }
  return { profile: trimmed, tag: "" };
}

/* ------------------------------------------------------------------ */
/* Station extraction — faithful port of the sheet's own app view      */
/* ------------------------------------------------------------------ */

interface GroupCols {
  groupName: string;
  memberCol: number;
  profileCol: number;
  cmsCol: number;
  stationCol: number;
}

const GROUPS: GroupCols[] = [
  { groupName: "Elite Station", memberCol: 0, profileCol: 1, cmsCol: 2, stationCol: 3 },
  { groupName: "Next-Up Station", memberCol: 5, profileCol: 6, cmsCol: 7, stationCol: 8 },
];

export function parseStations(grid: GridPayload | null | undefined): ParsedStation[] {
  const sheet = grid == null ? undefined : grid[0];
  if (!sheet || !Array.isArray(sheet.data)) return [];
  const rows = sheet.data;
  const stations: ParsedStation[] = [];

  const extractGroup = (g: GroupCols) => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]?.row || [];
      const stationVal = sval(r[g.stationCol]);
      const normalizedStation = stationVal.trim().toLowerCase();
      const normalizedMember = sval(r[g.memberCol]).trim().toLowerCase();
      // a real station row: "Station - N" in the station col, not a header
      if (
        normalizedStation.startsWith("station") &&
        normalizedStation !== "station" &&
        normalizedMember !== "member"
      ) {
        const rawMembers = sval(r[g.memberCol]);
        const members = rawMembers
          .split("\n")
          .map((m) => m.trim())
          .filter(Boolean)
          .map(parseMemberEntry);

        // profile rows run until the next station / the next "Member" header
        const profiles: RosterProfile[] = [];
        let lastRowIndex = rows[i].index_;
        for (let j = i; j < rows.length; j++) {
          const pr = rows[j]?.row || [];
          const nextStation = sval(pr[g.stationCol]).trim().toLowerCase();
          const nextHeader = sval(pr[g.memberCol]).trim();
          if (j > i && (nextStation || nextHeader === "Member")) break;
          lastRowIndex = rows[j].index_;
          const prof = sval(pr[g.profileCol]);
          const cms = sval(pr[g.cmsCol]);
          if (prof || cms) {
            const parsedProf = parseProfileEntry(prof);
            profiles.push({
              profile: parsedProf.profile,
              tag: parsedProf.tag,
              cms: cms.trim(),
            });
          }
        }

        stations.push({
          id: `${g.groupName}-${stationVal.trim()}-${i}`,
          group: g.groupName,
          stationName: stationVal.trim(),
          rowIndex: rows[i].index_,
          lastRowIndex,
          members,
          profiles,
        });
      }
    }
  };

  for (const g of GROUPS) extractGroup(g);
  return stations;
}

/* ------------------------------------------------------------------ */
/* Shift auto-assignment                                               */
/* ------------------------------------------------------------------ */

/**
 * Rule: every station runs 3 members on Morning/Evening/Night. Members with
 * a persisted shift keep it; the rest fill the open slots — females first
 * into Morning/Evening. A station is "valid" when 3 members cover all 3
 * shifts.
 */
export function computeRoster(stations: ParsedStation[]): RosterStation[] {
  return stations.map((st) => {
    // admin-assigned shifts pin first, then the sheet's own pins
    const usedShifts = new Set(
      st.members.map((m) => m.adminShift ?? m.persistedShift).filter(Boolean)
    );
    let femaleIdx = 0;
    let maleIdx = 0;
    const assignedMembers: RosterMember[] = st.members.map(({ id, name, persistedShift, adminShift }) => {
      const key = `${st.id}::${name}`;
      const isFemale = isFemaleName(name);
      let shift = adminShift ?? persistedShift;
      if (!shift) {
        if (isFemale) {
          const availableFemale = FEMALE_SHIFTS.find((s) => !usedShifts.has(s));
          shift = availableFemale || FEMALE_SHIFTS[femaleIdx % FEMALE_SHIFTS.length];
          femaleIdx += 1;
        } else {
          const availableMale = ALL_SHIFTS.find((s) => !usedShifts.has(s));
          shift = availableMale || ALL_SHIFTS[maleIdx % ALL_SHIFTS.length];
          maleIdx += 1;
        }
        usedShifts.add(shift);
      }
      return { id, name, key, isFemale, shift, persistedShift, adminShift: adminShift ?? null };
    });

    const coveredShifts = new Set(assignedMembers.map((m) => m.shift));
    const missingShifts = ALL_SHIFTS.filter((s) => !coveredShifts.has(s));
    const duplicateShifts = ALL_SHIFTS.filter(
      (s) => assignedMembers.filter((m) => m.shift === s).length > 1
    );
    const memberCount = assignedMembers.length;
    // Rules: exactly 3 members AND all 3 shifts covered AND no shift doubled.
    // (With 3 members "no duplicates" and "all covered" are equivalent, but a
    // station with 2 or 4+ members can satisfy one and break the other.)
    const isRuleValid = memberCount === 3 && missingShifts.length === 0;

    return { ...st, assignedMembers, memberCount, missingShifts, duplicateShifts, isRuleValid };
  });
}

/**
 * Members currently holding each shift in a station. This is the lookup for
 * the one-shift-per-member rule: before a POST can give `shift` to `member`,
 * the shift must be free (or held only by `member` themself, who is excluded
 * by the caller).
 */
export function shiftHoldersMap(st: RosterStation): Map<RosterShift, string[]> {
  const map = new Map<RosterShift, string[]>(ALL_SHIFTS.map((s) => [s, [] as string[]]));
  for (const m of st.assignedMembers) {
    map.get(m.shift)?.push(m.name);
  }
  return map;
}

export function computeStats(stations: RosterStation[]): RosterStats {
  let totalMembers = 0;
  let morning = 0;
  let evening = 0;
  let night = 0;
  for (const st of stations) {
    for (const m of st.assignedMembers) {
      totalMembers += 1;
      if (m.shift === "Morning") morning += 1;
      else if (m.shift === "Evening") evening += 1;
      else night += 1;
    }
  }
  return { totalStations: stations.length, totalMembers, morning, evening, night };
}

/**
 * Compute the full UI-ready roster from already-parsed stations (the DB
 * loader path). `overrides` are admin-assigned shifts from the dashboard DB —
 * pinned before auto-assignment so the 3/3 rule recomputes around them.
 */
export function buildRosterFromParsed(
  parsed: ParsedStation[],
  overrides: ShiftOverride[] = []
): {
  stations: RosterStation[];
  stats: RosterStats;
} {
  const stations = computeRoster(applyShiftOverrides(parsed, overrides));
  return { stations, stats: computeStats(stations) };
}

/**
 * Parse a raw grid payload into the full UI-ready station list (seeding /
 * test path — the live API reads from the database instead).
 * `overrides` are admin-assigned shifts from the dashboard DB — pinned
 * before auto-assignment so the 3/3 rule recomputes around them.
 */
export function buildRoster(
  grid: GridPayload | null | undefined,
  overrides: ShiftOverride[] = []
): {
  stations: RosterStation[];
  stats: RosterStats;
} {
  const stations = computeRoster(applyShiftOverrides(parseStations(grid), overrides));
  return { stations, stats: computeStats(stations) };
}

/**
 * Privacy rule: profile names & CMS leave the server only for a valid admin
 * session. Members and shifts stay visible to everyone — the roster is about
 * who is on which shift; profiles are the admin's address book. Non-admins
 * still get the profile COUNT so the card keeps its collapsed section,
 * just locked.
 */
export function applyProfilePrivacy(
  stations: RosterStation[],
  admin: boolean
): { stations: RosterStation[]; profilesVisible: boolean } {
  if (admin) return { stations, profilesVisible: true };
  return {
    stations: stations.map((st) => ({
      ...st,
      profiles: [],
      profileCount: st.profiles.length,
    })),
    profilesVisible: false,
  };
}
