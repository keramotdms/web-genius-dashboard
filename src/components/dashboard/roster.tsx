"use client";

/**
 * Station-Wise Shift Roster — a tab styled after the team's original roster
 * sheet app view (Elite Station = emerald/amber header, Next-Up Station =
 * blue-cyan gradient header, Morning/Evening/Night shift badges).
 *
 * Card bodies follow the dashboard theme (bg-card / bg-muted / border
 * tokens — so they match the rest of the dashboard in light AND dark
 * mode) while the gradient headers keep the reference look the team picked.
 *
 * DATA SOURCE: the dashboard database (RosterStation / RosterMember /
 * RosterProfile). The roster sheet is gone — admins manage members,
 * profiles and stations right here (POST /api/roster/manage).
 *
 * Rules:
 * 1. Profiles & CMS are admin-only. The server strips profile names for
 *    anyone without an admin session; the UI shows a locked row instead.
 * 2. Shifts are admin-assignable: with an admin session every member row
 *    gets a shift menu (POST/DELETE /api/roster/shift). Assignments are
 *    stored in RosterShiftOverride and applied on top of every read;
 *    everyone else sees the pinned/auto shifts read-only.
 * 3. Roster rules (3 members per station, 3 different shifts, no shift
 *    doubled) are enforced server-side: the manage API caps a station at
 *    3 members, the shift API refuses duplicate shifts and offers an
 *    explicit duty SWAP instead when the target shift is already held.
 *    The UI mirrors this — taken shifts render as "Swap with <name>".
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ALL_SHIFTS, shiftHoldersMap, stationKeyOf } from "@/lib/roster";
import type { RosterApiResponse, RosterMember, RosterProfile, RosterShift, RosterStation } from "@/lib/roster";
import { useAdmin } from "@/hooks/use-admin";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  Lock,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Sunset,
  Trash2,
  Undo2,
  UserPlus,
  Users,
  X,
} from "lucide-react";

/* ---------------------------------------------------------------- */
/* session cache — the last roster payload survives tab switches, so */
/* re-opening the tab renders INSTANTLY from cache and refreshes in  */
/* the background (the skeleton only ever shows on the first visit). */
/* Per-browser only: each visitor caches their own server response.  */
/* ---------------------------------------------------------------- */
type RosterPayload = RosterApiResponse & { profilesVisible?: boolean };
let sessionPayload: RosterPayload | null = null;

/* ---------------------------------------------------------------- */
/* shift styling — tonal tints that read on both dashboard themes   */
/* ---------------------------------------------------------------- */

function shiftBadgeClass(shift: RosterShift): string {
  if (shift === "Morning") {
    return "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800";
  }
  if (shift === "Evening") {
    return "bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-950/50 dark:text-indigo-200 dark:border-indigo-800";
  }
  return "bg-slate-200 text-slate-900 border-slate-400 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600";
}

/** Right-hand text for the 3-members / 3-shifts rule badge. */
function ruleStatusText(st: RosterStation): string {
  if (st.isRuleValid && st.duplicateShifts.length === 0) return "3/3 Shifts Covered";
  const parts: string[] = [];
  for (const d of st.duplicateShifts) {
    const n = st.assignedMembers.filter((m) => m.shift === d).length;
    parts.push(`${d} ×${n}`);
  }
  if (st.missingShifts.length > 0) parts.push(`Missing: ${st.missingShifts.join(", ")}`);
  return parts.join(" · ") || "Rule break";
}

/** Short per-station problem text for the summary banner. */
function ruleBreakText(st: RosterStation): string {
  const bits: string[] = [`${st.memberCount}/3 member`];
  const status = ruleStatusText(st);
  if (status !== "3/3 Shifts Covered") bits.push(status.toLowerCase());
  return `${st.stationName}: ${bits.join(", ")}`;
}

function ShiftIcon({ shift, className }: { shift: RosterShift; className?: string }) {
  if (shift === "Morning")
    return <Sun className={`h-3.5 w-3.5 text-amber-600 dark:text-amber-400 ${className ?? ""}`} />;
  if (shift === "Evening")
    return <Sunset className={`h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 ${className ?? ""}`} />;
  return <Moon className={`h-3.5 w-3.5 text-slate-600 dark:text-slate-300 ${className ?? ""}`} />;
}

function GroupShiftButton({
  active,
  onClick,
  activeClass,
  children,
}: {
  active: boolean;
  onClick: () => void;
  activeClass: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
        active
          ? activeClass
          : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
      }`}
    >
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- */
/* station card — dashboard-theme body, reference gradient header   */
/* ---------------------------------------------------------------- */

function StationCard({
  station,
  visibleMembers,
  canSeeProfiles,
  visitorMode,
  canAssign,
  assigning,
  onAssignShift,
  isProfilesOpen,
  onToggleProfiles,
  canManage,
  busyKey,
  onManage,
}: {
  station: RosterStation;
  visibleMembers: RosterStation["assignedMembers"];
  canSeeProfiles: boolean;
  visitorMode: boolean;
  canAssign: boolean;
  assigning: string | null;
  onAssignShift: (station: RosterStation, member: RosterMember, shift: RosterShift | null) => void;
  isProfilesOpen: boolean;
  onToggleProfiles: () => void;
  /** admin + not visitor mode — member/profile/station manage controls */
  canManage: boolean;
  busyKey: string | null;
  onManage: (action: string, body: Record<string, unknown>, successMsg?: string) => void;
}) {
  const isElite = station.group === "Elite Station";
  // who holds which shift — powers the swap hints (rule: ek shift-e ek jon)
  const holdersByShift = shiftHoldersMap(station);

  // local manage state — inline member rename / add, profile edit / add
  const [renameKey, setRenameKey] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [newMemberName, setNewMemberName] = useState("");
  const [editProfileId, setEditProfileId] = useState<string | null>(null);
  const [editProfileDraft, setEditProfileDraft] = useState({ profile: "", tag: "", cms: "" });
  const [newProfileDraft, setNewProfileDraft] = useState({ profile: "", tag: "", cms: "" });

  const submitRename = (member: RosterMember) => {
    const name = renameValue.trim();
    if (!name || name === member.name || !member.id) {
      setRenameKey(null);
      return;
    }
    onManage("rename-member", { memberId: member.id, name }, `${member.name} → ${name}`);
    setRenameKey(null);
  };

  const submitNewMember = () => {
    const name = newMemberName.trim();
    if (!name || !station.id) return;
    onManage("add-member", { stationId: station.id, name }, `${name} → ${station.stationName}`);
    setNewMemberName("");
  };

  const startProfileEdit = (p: RosterProfile) => {
    setEditProfileId(p.id ?? null);
    setEditProfileDraft({ profile: p.profile, tag: p.tag, cms: p.cms });
  };

  const submitProfileEdit = () => {
    const draft = {
      profile: editProfileDraft.profile.trim(),
      tag: editProfileDraft.tag.trim(),
      cms: editProfileDraft.cms.trim(),
    };
    if (!draft.profile || !editProfileId) return;
    onManage("update-profile", { profileId: editProfileId, ...draft }, "Profile updated");
    setEditProfileId(null);
  };

  const submitNewProfile = () => {
    const draft = {
      profile: newProfileDraft.profile.trim(),
      tag: newProfileDraft.tag.trim(),
      cms: newProfileDraft.cms.trim(),
    };
    if (!draft.profile || !station.id) return;
    onManage("add-profile", { stationId: station.id, ...draft }, `Profile "${draft.profile}" added`);
    setNewProfileDraft({ profile: "", tag: "", cms: "" });
  };
  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl bg-card text-foreground transition-all ${
        isElite
          ? "border-2 border-emerald-700/30 shadow-md shadow-emerald-950/5 dark:border-emerald-500/30"
          : "border-2 border-blue-500/40 shadow-lg shadow-blue-500/10 ring-1 ring-cyan-400/20"
      }`}
    >
      {/* gradient header — identical in light and dark mode */}
      <div
        className={`flex items-center justify-between px-5 py-3.5 ${
          isElite
            ? "border-b-2 border-amber-400 bg-gradient-to-r from-emerald-900 via-emerald-800 to-teal-900"
            : "border-b-2 border-cyan-300 bg-gradient-to-r from-blue-700 via-blue-600 to-cyan-600"
        }`}
      >
        <div>
          <span
            className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider ${
              isElite
                ? "border border-amber-400/60 bg-amber-400/20 text-amber-300"
                : "border border-cyan-300/40 bg-cyan-400/20 text-cyan-100"
            }`}
          >
            {station.group}
          </span>
          <h2 className="mt-1 text-lg font-bold text-white">{station.stationName}</h2>
        </div>
        {canManage && (
          <button
            type="button"
            disabled={busyKey === `delete-station:${station.id}`}
            title={`${station.stationName} delete — member + profile o muche jabe`}
            aria-label={`Delete ${station.stationName}`}
            onClick={() => {
              if (
                window.confirm(
                  `${station.stationName} delete korle tar shob member ar profile-o muche jabe. Sure?`
                )
              ) {
                onManage("delete-station", { stationId: station.id }, `${station.stationName} deleted`);
              }
            }}
            className="rounded-md border border-white/20 bg-white/10 p-1.5 text-white/90 transition-colors hover:border-red-300/60 hover:bg-red-500/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-wait disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 space-y-3 p-5">
        {/* 3-members / 3-shifts rule badge */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
            station.isRuleValid && station.duplicateShifts.length === 0
              ? "border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          }`}
        >
          <span>
            Members: {station.memberCount}/3{station.memberCount !== 3 && " — 3 jon howa dorkar"}
          </span>
          <span>{ruleStatusText(station)}</span>
        </div>

        {visibleMembers.length === 0 ? (
          <div className="text-sm italic text-muted-foreground">Ei filter-e kono member nei.</div>
        ) : (
          visibleMembers.map((member) => (
            <div
              key={member.key}
              className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-muted p-3 transition-colors hover:bg-accent sm:flex-row sm:items-center dark:bg-muted/40 dark:hover:bg-muted/70"
            >
              <div className="flex min-w-0 items-center gap-2">
                {renameKey === member.key ? (
                  <form
                    className="flex min-w-0 items-center gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitRename(member);
                    }}
                  >
                    <Input
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      className="h-7 w-44 text-sm"
                      autoFocus
                      aria-label={`Rename ${member.name}`}
                    />
                    <button
                      type="submit"
                      disabled={!renameValue.trim() || busyKey === `rename-member:${member.id}`}
                      title="Save naam"
                      className="rounded p-1 text-emerald-600 transition-colors hover:bg-emerald-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:text-emerald-400"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenameKey(null)}
                      title="Cancel"
                      className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <span className="truncate text-sm font-medium text-foreground">{member.name}</span>
                )}
                {member.isFemale && (
                  <span className="shrink-0 rounded-full bg-pink-100 px-2 py-0.5 text-[11px] font-medium text-pink-800 dark:bg-pink-950/50 dark:text-pink-200">
                    Girl
                  </span>
                )}
                {canManage && renameKey !== member.key && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenameKey(member.key);
                      setRenameValue(member.name);
                    }}
                    title="Naam change korun"
                    aria-label={`Rename ${member.name}`}
                    className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {canAssign ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        disabled={assigning === member.key}
                        aria-label={`Assign shift for ${member.name}`}
                        title={
                          member.adminShift
                            ? `Admin-assigned — aage chilo: ${member.persistedShift ?? "auto"}`
                            : "Shift assign korte click korun — free shift-e boshbe, karo jaygay thakle swap hobe"
                        }
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-all hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60 ${shiftBadgeClass(
                          member.shift
                        )} ${member.adminShift ? "ring-2 ring-amber-400/70" : ""}`}
                      >
                        <ShiftIcon shift={member.shift} />
                        {member.shift}
                        <ChevronDown className="h-3 w-3 opacity-60" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                        Shift assign — {member.name}
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {ALL_SHIFTS.map((sh) => {
                        const holders = (holdersByShift.get(sh) ?? []).filter(
                          (n) => n !== member.name
                        );
                        const takenCount = holders.length;
                        const isOwn = sh === member.shift;
                        return (
                          <DropdownMenuItem
                            key={sh}
                            disabled={isOwn || takenCount > 1}
                            onClick={() => onAssignShift(station, member, sh)}
                            title={
                              isOwn
                                ? "Ekhon ei shift-ei ache"
                                : takenCount > 1
                                  ? `${sh} shift-e ${takenCount} jon ache — age sheet-e duplicate thik korun`
                                  : takenCount === 1
                                    ? `Swap: ${holders[0]} er shift ${member.shift}-e chole jabe`
                                    : undefined
                            }
                            className="gap-2 text-xs"
                          >
                            <ShiftIcon shift={sh} />
                            {sh}
                            {isOwn ? (
                              <Check className="ml-auto h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : takenCount > 0 ? (
                              takenCount > 1 ? (
                                <span className="ml-auto text-[10px] font-medium text-muted-foreground">
                                  {takenCount} jon
                                </span>
                              ) : (
                                <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                  <ArrowLeftRight className="h-3 w-3" />
                                  swap · {holders[0].split(" ")[0]}
                                </span>
                              )
                            ) : null}
                          </DropdownMenuItem>
                        );
                      })}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={!member.adminShift}
                        onClick={() => onAssignShift(station, member, null)}
                        className="gap-2 text-xs"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        Pin/auto-e ferot (revert)
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) :(
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${shiftBadgeClass(
                      member.shift
                    )}`}
                    title={
                      member.persistedShift
                        ? "Pinned shift"
                        : "Shift auto-assigned (kono pin nei)"
                    }
                  >
                    <ShiftIcon shift={member.shift} />
                    {member.shift}
                  </div>
                )}
                {canManage && member.id && (
                  <button
                    type="button"
                    disabled={busyKey === `remove-member:${member.id}`}
                    title={`${member.name} remove`}
                    aria-label={`Remove ${member.name}`}
                    onClick={() => {
                      if (
                        window.confirm(
                          `${member.name} ke ei station theke remove korle tar shift assignment-o muche jabe. Sure?`
                        )
                      ) {
                        onManage("remove-member", { memberId: member.id }, `${member.name} removed`);
                      }
                    }}
                    className="rounded-md border border-transparent p-1.5 text-muted-foreground transition-colors hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}

        {canManage && station.memberCount < 3 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitNewMember();
            }}
            className="flex items-center gap-2 rounded-lg border border-dashed border-border p-2.5"
          >
            <UserPlus className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              placeholder={`Notun member er naam (ekhon ${station.memberCount}/3)`}
              className="h-8 text-sm"
              aria-label={`Add member to ${station.stationName}`}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={!newMemberName.trim() || busyKey === `add-member:${station.id}`}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add
            </Button>
          </form>
        )}
      </div>

      {/* Profiles & CMS — admin only; locked bar (with count, no names) for others.
          Admins also manage profiles right here (edit / remove / add). */}
      {(station.profiles.length > 0 || (station.profileCount ?? 0) > 0 || canManage) && (
        <div className="border-t border-border bg-muted/30">
          {!canSeeProfiles ? (
            <div
              className="flex w-full select-none items-center justify-between px-5 py-2.5 text-xs font-medium text-muted-foreground"
              title="Admin login korle profile gulo dekha jabe"
            >
              <span className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" />
                Profiles &amp; CMS ({station.profileCount}) — Hidden (admin only)
              </span>
            </div>
          ) : visitorMode ? (
            <div className="flex w-full select-none items-center justify-between px-5 py-2.5 text-xs font-medium text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" />
                Profiles &amp; CMS (Hidden for visitors)
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onToggleProfiles}
              aria-expanded={isProfilesOpen}
              className={`flex w-full items-center justify-between px-5 py-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                isElite
                  ? "text-emerald-700 hover:text-emerald-600 dark:text-emerald-300 dark:hover:text-emerald-200"
                  : "text-blue-700 hover:text-blue-600 dark:text-blue-300 dark:hover:text-blue-200"
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5" />
                Profiles &amp; CMS ({station.profiles.length})
              </span>
              {isProfilesOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          )}
          {canSeeProfiles && !visitorMode && isProfilesOpen && (station.profiles.length > 0 || canManage) && (
            <div className="space-y-2.5 px-5 pb-3.5">
              <span className="text-[11px] font-medium text-muted-foreground">Profile list &amp; tags</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {station.profiles.map((p, idx) => (
                  <div
                    key={p.id ?? `${station.id}-${idx}`}
                    className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                  >
                    {canManage && editProfileId && p.id === editProfileId ? (
                      <form
                        className="flex flex-col gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          submitProfileEdit();
                        }}
                      >
                        <Input
                          value={editProfileDraft.profile}
                          onChange={(e) => setEditProfileDraft({ ...editProfileDraft, profile: e.target.value })}
                          placeholder="Profile name"
                          className="h-7 text-xs"
                          autoFocus
                          aria-label="Edit profile name"
                        />
                        <div className="flex gap-1.5">
                          <Input
                            value={editProfileDraft.tag}
                            onChange={(e) => setEditProfileDraft({ ...editProfileDraft, tag: e.target.value })}
                            placeholder="Tag (RDP…)"
                            className="h-7 text-xs"
                            aria-label="Edit profile tag"
                          />
                          <Input
                            value={editProfileDraft.cms}
                            onChange={(e) => setEditProfileDraft({ ...editProfileDraft, cms: e.target.value })}
                            placeholder="CMS"
                            className="h-7 text-xs"
                            aria-label="Edit profile CMS"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="submit"
                            disabled={!editProfileDraft.profile.trim() || busyKey === `update-profile:${editProfileId}`}
                            title="Save"
                            className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800 transition-colors hover:bg-emerald-200 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900"
                          >
                            <Check className="h-3 w-3" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditProfileId(null)}
                            title="Cancel"
                            className="rounded border border-border px-2 py-0.5 font-medium text-muted-foreground transition-colors hover:bg-muted"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-medium text-foreground">{p.profile}</span>
                          {p.tag && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                              {p.tag}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className="text-muted-foreground">{p.cms || "—"}</span>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => startProfileEdit(p)}
                                title="Profile edit"
                                aria-label={`Edit profile ${p.profile}`}
                                className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `remove-profile:${p.id}`}
                                title="Profile remove"
                                aria-label={`Remove profile ${p.profile}`}
                                onClick={() => {
                                  if (window.confirm(`Profile "${p.profile}" remove korbe?`)) {
                                    onManage("remove-profile", { profileId: p.id }, `Profile "${p.profile}" removed`);
                                  }
                                }}
                                className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {canManage && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitNewProfile();
                  }}
                  className="flex flex-col gap-1.5 rounded-md border border-dashed border-border px-2.5 py-2"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <Plus className="h-3 w-3" />
                    Notun profile add korun
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    <Input
                      value={newProfileDraft.profile}
                      onChange={(e) => setNewProfileDraft({ ...newProfileDraft, profile: e.target.value })}
                      placeholder="Profile name"
                      className="h-8 text-xs"
                      aria-label="New profile name"
                    />
                    <Input
                      value={newProfileDraft.tag}
                      onChange={(e) => setNewProfileDraft({ ...newProfileDraft, tag: e.target.value })}
                      placeholder="Tag (optional)"
                      className="h-8 text-xs"
                      aria-label="New profile tag"
                    />
                    <Input
                      value={newProfileDraft.cms}
                      onChange={(e) => setNewProfileDraft({ ...newProfileDraft, cms: e.target.value })}
                      placeholder="CMS (optional)"
                      className="h-8 text-xs"
                      aria-label="New profile CMS"
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      disabled={!newProfileDraft.profile.trim() || busyKey === `add-profile:${station.id}`}
                    >
                      <Plus className="mr-1 h-3 w-3" />
                      Add profile
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- */
/* main tab                                                          */
/* ---------------------------------------------------------------- */

type GroupFilter = "ALL" | "Elite Station" | "Next-Up Station";
type ShiftFilter = "ALL" | RosterShift;

export default function Roster() {
  // seed from the session cache so a tab switch paints the previous payload
  // immediately — the fetch below then silently refreshes it
  const [payload, setPayload] = useState<RosterPayload | null>(() => sessionPayload);
  const [loading, setLoading] = useState(!sessionPayload);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [groupFilter, setGroupFilter] = useState<GroupFilter>("ALL");
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [visitorMode, setVisitorMode] = useState(false);
  const [expandedProfiles, setExpandedProfiles] = useState<Record<string, boolean>>({});
  const [assigning, setAssigning] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [showAddStation, setShowAddStation] = useState(false);
  const [newStationGroup, setNewStationGroup] = useState<"Elite Station" | "Next-Up Station">("Elite Station");
  const [newStationName, setNewStationName] = useState("");

  const { toast } = useToast();
  const admin = useAdmin((s) => s.admin);
  const adminChecked = useAdmin((s) => s.checked);
  const refreshAdmin = useAdmin((s) => s.refresh);

  const load = useCallback(async (refresh = false) => {
    // with a cached payload this behaves like a background refresh — the UI
    // keeps showing the roster while the fetch runs, nothing blocks
    if (refresh || sessionPayload) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch("/api/roster", { cache: "no-store" });
      const json = (await res.json()) as RosterPayload;
      if (!json.ok) throw new Error(json.error ?? "Roster sync failed");
      sessionPayload = json;
      setPayload(json);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Roster sync failed");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    refreshAdmin();
  }, [load, refreshAdmin]);

  // when the admin session flips (login/logout) the profile data changes
  // server-side — re-sync so the section appears/disappears immediately
  const adminRef = useRef(admin);
  useEffect(() => {
    if (!adminChecked) return;
    if (adminRef.current === admin) return;
    adminRef.current = admin;
    load(true);
    if (!admin) {
      setVisitorMode(false);
      setExpandedProfiles({});
    }
  }, [admin, adminChecked, load]);

  const stations = payload?.stations ?? [];
  // server confirms profile visibility; UI mirrors it
  const canSeeProfiles = Boolean(admin && payload?.profilesVisible);
  // shift assignment is admin-only and server-enforced — isAdmin comes from
  // the API itself, so a stale client flag can never show the controls
  const canAssign = Boolean(payload?.isAdmin) && !visitorMode;

  // group + shift + search filter (member / profile / station name)
  const filteredStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stations
      .filter((st) => {
        if (groupFilter !== "ALL" && st.group !== groupFilter) return false;
        if (shiftFilter !== "ALL" && !st.assignedMembers.some((m) => m.shift === shiftFilter)) return false;
        if (q) {
          const matchMember = st.assignedMembers.some((m) => m.name.toLowerCase().includes(q));
          const matchProfile =
            canSeeProfiles &&
            !visitorMode &&
            st.profiles.some((p) => p.profile.toLowerCase().includes(q) || p.cms.toLowerCase().includes(q));
          const matchStation = st.stationName.toLowerCase().includes(q);
          return matchMember || matchProfile || matchStation;
        }
        return true;
      })
      .map((st) => ({
        ...st,
        visibleMembers: st.assignedMembers.filter((m) => {
          if (shiftFilter !== "ALL" && m.shift !== shiftFilter) return false;
          if (q) {
            const matchStation = st.stationName.toLowerCase().includes(q);
            const matchProfile =
              canSeeProfiles &&
              !visitorMode &&
              st.profiles.some((p) => p.profile.toLowerCase().includes(q) || p.cms.toLowerCase().includes(q));
            if (!matchStation && !matchProfile) {
              return m.name.toLowerCase().includes(q);
            }
          }
          return true;
        }),
      }));
  }, [stations, groupFilter, shiftFilter, searchQuery, canSeeProfiles, visitorMode]);

  const stats = payload?.stats;
  const syncTime = payload?.syncedAt
    ? new Date(payload.syncedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : "";

  const toggleProfiles = (stationId: string) =>
    setExpandedProfiles((prev) => ({ ...prev, [stationId]: !prev[stationId] }));

  /** admin assigns/swaps/reverts a member's shift — stored in RosterShiftOverride.
   *  Taken shift + swap intent → server atomically exchanges duties (rule 2 kept). */
  const assignShift = useCallback(
    async (station: RosterStation, member: RosterMember, shift: RosterShift | null) => {
      if (!payload?.isAdmin) return;
      const stationKey = stationKeyOf(station.group, station.stationName);
      setAssigning(member.key);
      try {
        const res = shift
          ? await fetch("/api/roster/shift", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ stationKey, memberName: member.name, shift, swap: true }),
            })
          : await fetch(
              `/api/roster/shift?stationKey=${encodeURIComponent(stationKey)}&memberName=${encodeURIComponent(member.name)}`,
              { method: "DELETE" }
            );
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          swap?: { member: string; to: RosterShift } | null;
        };
        if (!res.ok || !json.ok) throw new Error(json.error ?? "Shift assign kora jayni");
        await load(true);
        if (shift && json.swap) {
          toast({
            title: "Shift swap hoyeche",
            description: `${member.name} → ${shift} · ${json.swap.member} → ${json.swap.to}`,
          });
        } else {
          toast({
            title: shift ? "Shift assigned" : "Shift reverted",
            description: shift
              ? `${member.name} → ${shift}`
              : `${member.name} abar pinned/auto shift-e ferot gele.`,
          });
        }
      } catch (e) {
        toast({
          title: "Shift assign failed",
          description: e instanceof Error ? e.message : "Abar try korun.",
          variant: "destructive",
        });
      } finally {
        setAssigning(null);
      }
    },
    [payload?.isAdmin, load, toast]
  );

  /** admin roster CRUD (stations / members / profiles) — POST /api/roster/manage.
   *  The server recomputes the roster from the same tables, so every change
   *  lands for everyone right after the reload. */
  const manage = useCallback(
    async (action: string, body: Record<string, unknown>, successMsg?: string): Promise<boolean> => {
      if (!payload?.isAdmin) return false;
      setBusyKey(`${action}:${String(body.stationId ?? body.memberId ?? body.profileId ?? "")}`);
      try {
        const res = await fetch("/api/roster/manage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...body }),
        });
        const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || !json.ok) throw new Error(json.error ?? "Roster update kora jayni");
        await load(true);
        if (successMsg) toast({ title: successMsg });
        return true;
      } catch (e) {
        toast({
          title: "Roster update failed",
          description: e instanceof Error ? e.message : "Abar try korun.",
          variant: "destructive",
        });
        return false;
      } finally {
        setBusyKey(null);
      }
    },
    [payload?.isAdmin, load, toast]
  );

  return (
    <div className="space-y-6">
      {/* header card */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 shadow-sm md:flex-row md:items-center">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-foreground md:text-2xl">
            <Building2 className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            Station-Wise Shift Roster
          </h2>
          <p className="mt-1 text-xs text-muted-foreground md:text-sm">
            Roster data dashboard database-e save kora — kono sheet er upor nirbhorsito nei.
            {payload?.isAdmin
              ? " Admin hisebe station, member, profile ar shift shob ekhanei manage kora jay."
              : " Update gulo admin ra ekhanei kore — shohojae dekha jay."}
            {syncTime ? ` Last updated ${syncTime}.` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          {admin && (
            <button
              type="button"
              onClick={() => {
                setVisitorMode((prev) => !prev);
                setExpandedProfiles({});
              }}
              aria-pressed={visitorMode}
              title="Visitor mode-e profile name hide thakbe"
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
                visitorMode
                  ? "border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                  : "border-transparent bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              <Lock className={`h-4 w-4 ${visitorMode ? "text-amber-700 dark:text-amber-300" : "text-slate-600 dark:text-slate-300"}`} />
              {visitorMode ? "Visitor Mode: ON" : "Visitor Mode"}
            </button>
          )}
          {payload?.isAdmin && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowAddStation((v) => !v)}
              aria-expanded={showAddStation}
            >
              <Plus className="mr-1 h-4 w-4" />
              Notun Station
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => load(true)} disabled={refreshing}>
            <RefreshCw className={`mr-1 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Syncing…" : "Refresh"}
          </Button>
        </div>
      </div>

      {/* admin: new station form — the roster lives in the DB, stations are created here */}
      {payload?.isAdmin && showAddStation && (
        <div className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <GroupShiftButton
              active={newStationGroup === "Elite Station"}
              onClick={() => setNewStationGroup("Elite Station")}
              activeClass="bg-emerald-700 text-amber-50 shadow-sm dark:border dark:border-amber-400/60 dark:bg-emerald-800 dark:text-amber-300"
            >
              Elite Station
            </GroupShiftButton>
            <GroupShiftButton
              active={newStationGroup === "Next-Up Station"}
              onClick={() => setNewStationGroup("Next-Up Station")}
              activeClass="bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-md shadow-blue-500/25"
            >
              Next-Up Station
            </GroupShiftButton>
            <Input
              value={newStationName}
              onChange={(e) => setNewStationName(e.target.value)}
              placeholder="Station - 9"
              className="w-44"
              aria-label="Notun station naam"
            />
            <Button
              size="sm"
              disabled={!newStationName.trim() || busyKey === "add-station:"}
              onClick={async () => {
                const done = await manage(
                  "add-station",
                  { group: newStationGroup, stationName: newStationName.trim() },
                  `${newStationName.trim()} added`
                );
                if (done) {
                  setNewStationName("");
                  setShowAddStation(false);
                }
              }}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowAddStation(false)}>
              Cancel
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Notun station ta khali thakbe — station card theke 3 jon member add korte hobe (3 members × 3 shifts rule).
          </p>
        </div>
      )}

      {/* stale / error banner */}
      {payload?.stale && payload.error && (
        <div className="rounded-lg border border-amber-300 bg-amber-100 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {payload.error}
        </div>
      )}
      {error && !payload && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive">
          {error}
          <button type="button" onClick={() => load(true)} className="ml-2 underline underline-offset-2">
            Retry
          </button>
        </div>
      )}

      {/* stat cards */}
      {loading && !payload ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-[76px] rounded-xl" />
          ))}
        </div>
      ) : (
        stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-xl border bg-card p-4 shadow-sm">
              <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Total Stations</div>
              <div className="mt-1 text-2xl font-bold text-foreground">{stats.totalStations}</div>
            </div>
            <div className="rounded-xl border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <Users className="h-3.5 w-3.5" />
                Total Members
              </div>
              <div className="mt-1 text-2xl font-bold text-foreground">{stats.totalMembers}</div>
            </div>
            <div className="rounded-xl border border-amber-300 bg-amber-100 p-4 shadow-sm dark:border-amber-800 dark:bg-amber-950/40">
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-amber-900 dark:text-amber-200">
                <Sun className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" />
                Morning Shift
              </div>
              <div className="mt-1 text-2xl font-bold text-amber-950 dark:text-amber-100">{stats.morning}</div>
            </div>
            <div className="rounded-xl border border-indigo-300 bg-indigo-100 p-4 shadow-sm dark:border-indigo-800 dark:bg-indigo-950/40">
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
                <Sunset className="h-3.5 w-3.5 text-indigo-700 dark:text-indigo-400" />
                Evening Shift
              </div>
              <div className="mt-1 text-2xl font-bold text-indigo-950 dark:text-indigo-100">{stats.evening}</div>
            </div>
            <div className="col-span-2 rounded-xl border border-slate-400 bg-slate-200 p-4 shadow-sm sm:col-span-1 dark:border-slate-600 dark:bg-slate-800/60">
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-800 dark:text-slate-200">
                <Moon className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
                Night Shift
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-950 dark:text-slate-50">{stats.night}</div>
            </div>
          </div>
        )
      )}

      {/* filter bar */}
      {!loading && stations.length > 0 && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-4 shadow-sm lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <GroupShiftButton
              active={groupFilter === "ALL"}
              onClick={() => setGroupFilter("ALL")}
              activeClass="bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
            >
              Shob Station
            </GroupShiftButton>
            <GroupShiftButton
              active={groupFilter === "Elite Station"}
              onClick={() => setGroupFilter("Elite Station")}
              activeClass="bg-emerald-700 text-amber-50 shadow-sm dark:border dark:border-amber-400/60 dark:bg-emerald-800 dark:text-amber-300"
            >
              Elite Station
            </GroupShiftButton>
            <GroupShiftButton
              active={groupFilter === "Next-Up Station"}
              onClick={() => setGroupFilter("Next-Up Station")}
              activeClass="bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-md shadow-blue-500/25"
            >
              Next-Up Station
            </GroupShiftButton>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["ALL", "Morning", "Evening", "Night"] as ShiftFilter[]).map((sh) => (
              <GroupShiftButton
                key={sh}
                active={shiftFilter === sh}
                onClick={() => setShiftFilter(sh)}
                activeClass="bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
              >
                {sh !== "ALL" && <ShiftIcon shift={sh} />}
                {sh === "ALL" ? "Shob Shift" : sh}
              </GroupShiftButton>
            ))}
          </div>
          <div className="relative w-full lg:w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Member, profile, station..."
              className="pl-9"
              aria-label="Search roster"
            />
          </div>
        </div>
      )}

      {/* roster rules summary — 3 members per station, 3 different shifts */}
      {!loading && stations.length > 0 && (() => {
        const breaks = stations.filter((s) => !s.isRuleValid || s.duplicateShifts.length > 0);
        return breaks.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-100 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Roster rules OK — {stations.length}/{stations.length} station-e 3 jon member, prottek shift-e ekjon kore duty korche.
          </div>
        ) : (
          <div className="rounded-xl border border-amber-300 bg-amber-100 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Roster rules break hocche — {breaks.length} ta station:
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 pl-6">
              {breaks.map((s) => (
                <span key={s.id}>
                  {s.group === "Elite Station" ? "Elite" : "Next-Up"} {ruleBreakText(s)}
                </span>
              ))}
            </div>
            <p className="mt-1.5 pl-6 text-[11px] font-normal opacity-80">
              {payload?.isAdmin
                ? "Admin login ache — station card thekei member add/remove kore ei break gulo ekhanei fix kora jay."
                : "Admin login korle dashboard thekei member add/remove kore ei break gulo fix kora jay."}
            </p>
          </div>
        );
      })()}

      {/* station grid */}
      {loading && !payload ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-72 rounded-xl" />
          ))}
        </div>
      ) : filteredStations.length === 0 ? (
        <div className="rounded-xl border bg-card p-10 text-center text-muted-foreground">
          Kono station ba member pawa jayni.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {filteredStations.map((station) => (
            <StationCard
              key={station.id}
              station={station}
              visibleMembers={station.visibleMembers}
              canSeeProfiles={canSeeProfiles}
              visitorMode={visitorMode}
              canAssign={canAssign}
              assigning={assigning}
              onAssignShift={(st, m, sh) => void assignShift(st, m, sh)}
              isProfilesOpen={!!expandedProfiles[station.id]}
              onToggleProfiles={() => toggleProfiles(station.id)}
              canManage={canAssign}
              busyKey={busyKey}
              onManage={(action, body, msg) => void manage(action, body, msg)}
            />
          ))}
        </div>
      )}

      <p className="text-center text-xs text-muted-foreground">
        {payload?.isAdmin
          ? "Admin tip: shift badge-e click korle Morning/Evening/Night assign kora jay (karu jaygay thakle duty SWAP hoy). Pencil icon diye member-er naam change hoy, X diye member/profile remove hoy, 3-er kom station-e member add kora jay — shob changes database-e save hoy."
          : "Ekta station-e 3 jon — Morning, Evening, Night, kokhono ek-i shift-e ek-er beshi na. Shift badlate hole admin der shathe jogajog korun — database-e update shohojae ekhane dekha jay."}
      </p>
    </div>
  );
}
