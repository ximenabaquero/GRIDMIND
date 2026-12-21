import type { BossResult, BossResultData, Cell, Track } from "./types";
import { getMondayOfWeek, getWeekId, isWeekBefore, offsetWeek } from "./types";
import { getTodayLocal } from "./today";
import { getBossTier } from "./bossTiers";

// ════════════════════════════════════════════════════════════════════════════
// Weekly boss resolution. Pure functions: no React, no Supabase, and the current week
// is a parameter (only isSettledBossWeek defaults it to the clock). The one side effect
// in this file is removeLegacyBossResults (localStorage).
//
// The formula is the one the app already used, live in BossCard / Dashboard and in
// the old result of gridStore.goToWeek:
//
//   pct  = Math.round(100 × doneCells / totalTarget)
//   tier = getBossTier(pct)        ≥100 victory · ≥70 wounded · <70 defeat
//
//   totalTarget = Σ weeklyTarget of the week's tracks
//   doneCells   = the week's cells with status "done" of those tracks, NOT capped per
//                 track: bonus cells past a track's target count, so pct can pass 100.
//
// "The week's tracks" are the tracks that were active when the week ENDED (local
// Monday 00:00 of the next week): created before that moment and not archived before it.
//   - A track created mid-week counts with its whole weekly target, as BossCard's HP bar
//     showed it for the rest of that week.
//   - A track archived mid-week doesn't count at all: neither its target nor its done
//     cells. (Live, its target already disappeared while its done cells still counted.)
//   - A track created after the week, or archived before it began, doesn't count.
// A week without tracks has no fight: no result.
// ════════════════════════════════════════════════════════════════════════════

/** The track fields the resolution needs (a Track fits). archivedAt null/undefined = active. */
export type BossTrack = Pick<Track, "id" | "weeklyTarget" | "createdAt"> & { archivedAt?: number | null };

/** A cell with status "done" (only these count). */
export type DoneCellRef = Pick<Cell, "weekId" | "trackId">;

/** Prefix of the old local-only history in localStorage: `boss_result_<weekId>`. */
export const LEGACY_BOSS_RESULT_PREFIX = "boss_result_";

/** How far back the history is rebuilt from cells, in weeks. */
export const BOSS_HISTORY_MAX_WEEKS = 52;

/** Only a week that has already ended (before today's LOCAL ISO week) can be settled.
 *  The current week never is: its cells can still change. */
export function isSettledBossWeek(
  weekId: string,
  todayWeekId: string = getTodayLocal().weekId
): boolean {
  return isWeekBefore(weekId, todayWeekId);
}

/** Local midnight (ms) of the Monday that starts `weekId`. */
function getLocalWeekStart(weekId: string): number {
  const monday = getMondayOfWeek(weekId); // UTC midnight of that Monday's calendar date
  return new Date(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate()).getTime();
}

/** [startMs, endMs) of an ISO week in the user's LOCAL time, the same time getTodayLocal uses. */
export function getLocalWeekBounds(weekId: string): { startMs: number; endMs: number } {
  return { startMs: getLocalWeekStart(weekId), endMs: getLocalWeekStart(offsetWeek(weekId, 1)) };
}

/** Whether a track takes part in a week's fight: it was active when the week ended. */
export function isTrackInBossWeek(track: BossTrack, weekId: string): boolean {
  const { endMs } = getLocalWeekBounds(weekId);
  return track.createdAt < endMs && (track.archivedAt == null || track.archivedAt >= endMs);
}

function weeklyTargetOf(track: BossTrack): number {
  return Number.isFinite(track.weeklyTarget) ? Math.max(0, track.weeklyTarget) : 0;
}

/** The completion percentage (see the formula above). `totalTarget` must be > 0. */
export function computeBossPct(doneCells: number, totalTarget: number): number {
  return Math.round((doneCells / totalTarget) * 100);
}

/** The fight of any week (the current one too, for BossCard's live HP).
 *  `doneCells` may hold other weeks' cells: only `weekId`'s count. null when the week
 *  has no tracks. */
export function computeBossWeek(
  weekId: string,
  tracks: readonly BossTrack[],
  doneCells: readonly DoneCellRef[]
): BossResultData | null {
  const counted = tracks.filter((t) => isTrackInBossWeek(t, weekId));
  const totalTarget = counted.reduce((sum, t) => sum + weeklyTargetOf(t), 0);
  if (totalTarget <= 0) return null;
  const countedIds = new Set(counted.map((t) => t.id));
  const done = doneCells.filter((c) => c.weekId === weekId && countedIds.has(c.trackId)).length;
  const pct = computeBossPct(done, totalTarget);
  return { weekId, pct, tier: getBossTier(pct), doneCells: done, totalTarget };
}

/** Settles a finished week. null for the current or a future week, and for a week
 *  without tracks. */
export function resolveBossWeek(
  weekId: string,
  tracks: readonly BossTrack[],
  doneCells: readonly DoneCellRef[],
  todayWeekId: string
): BossResultData | null {
  if (!isSettledBossWeek(weekId, todayWeekId)) return null;
  return computeBossWeek(weekId, tracks, doneCells);
}

/** resolveBossWeek for several weeks; weeks without a result are left out. */
export function resolveBossWeeks(
  weekIds: readonly string[],
  tracks: readonly BossTrack[],
  doneCells: readonly DoneCellRef[],
  todayWeekId: string
): BossResultData[] {
  return weekIds.flatMap((weekId) => {
    const result = resolveBossWeek(weekId, tracks, doneCells, todayWeekId);
    return result ? [result] : [];
  });
}

/** First week of the history window: `maxWeeks` weeks before today's week. */
export function getBossHistoryStart(todayWeekId: string, maxWeeks: number = BOSS_HISTORY_MAX_WEEKS): string {
  return offsetWeek(todayWeekId, -maxWeeks);
}

/** The week the boss history starts in: the week of the user's first track (archived ones
 *  included), or the week after it when that track was created after the week's Monday.
 *  Someone who signs up on a Sunday never had a fair fight that week (every track counts
 *  with its whole weekly target), so their first result would be a near-0% defeat.
 *  Monday is read in local time, like the weeks themselves. */
export function getBossHistoryFirstWeek(firstCreatedAt: number): string {
  const created = new Date(firstCreatedAt);
  const weekId = getWeekId(created);
  return created.getDay() === 1 ? weekId : offsetWeek(weekId, 1);
}

/** The finished weeks that still need a result, oldest first: from the first week of the
 *  history (getBossHistoryFirstWeek) to the week before today, at most `maxWeeks` back,
 *  without the weeks already resolved and the weeks that had no tracks (those can never
 *  get a result, so they would otherwise be asked for again on every load). */
export function selectWeeksToResolve(options: {
  todayWeekId: string;
  tracks: readonly BossTrack[];
  resolvedWeekIds: Iterable<string>;
  maxWeeks?: number;
}): string[] {
  const { todayWeekId, tracks, maxWeeks = BOSS_HISTORY_MAX_WEEKS } = options;
  const createdAts = tracks.map((t) => t.createdAt).filter(Number.isFinite);
  if (createdAts.length === 0 || maxWeeks <= 0) return [];

  const firstWeekId = getBossHistoryFirstWeek(Math.min(...createdAts));
  const capWeekId = getBossHistoryStart(todayWeekId, maxWeeks);
  const resolved = new Set(options.resolvedWeekIds);
  const missing: string[] = [];
  for (
    let weekId = isWeekBefore(firstWeekId, capWeekId) ? capWeekId : firstWeekId;
    isWeekBefore(weekId, todayWeekId);
    weekId = offsetWeek(weekId, 1)
  ) {
    const hasFight = tracks.some((t) => weeklyTargetOf(t) > 0 && isTrackInBossWeek(t, weekId));
    if (hasFight && !resolved.has(weekId)) missing.push(weekId);
  }
  return missing;
}

/** The result whose modal should be shown: the newest settled one, if it hasn't been seen
 *  yet (seenAt is stored, so "seen" holds on every device). An older unseen result is
 *  never shown: once a newer week is settled it is old news, and showing the newest
 *  marks every older one as seen too (markBossResultsSeenUpTo). */
export function pickBossResultToShow<T extends Pick<BossResult, "weekId" | "seenAt">>(
  results: readonly T[],
  todayWeekId: string
): T | null {
  let newest: T | null = null;
  for (const result of results) {
    if (!isSettledBossWeek(result.weekId, todayWeekId)) continue;
    if (!newest || isWeekBefore(newest.weekId, result.weekId)) newest = result;
  }
  return newest && newest.seenAt == null ? newest : null;
}

/** Marks as seen, at `seenAt`, every unseen result up to `weekId` included (what the
 *  query of the same name does in the table). Returns a new map; seen results keep
 *  their original seenAt. */
export function markBossResultsSeenUpTo(
  results: Readonly<Record<string, BossResult>>,
  weekId: string,
  seenAt: number
): Record<string, BossResult> {
  const next: Record<string, BossResult> = {};
  for (const [id, result] of Object.entries(results)) {
    const markIt = result.seenAt == null && !isWeekBefore(weekId, result.weekId);
    next[id] = markIt ? { ...result, seenAt } : result;
  }
  return next;
}

/** Deletes the old local-only history (`boss_result_<weekId>` in localStorage): it can hold
 *  false mid-week defeats (B4) and is replaced by the table rebuilt from cells. A no-op
 *  when localStorage is unavailable (SSR, private mode, blocked storage). */
export function removeLegacyBossResults(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(LEGACY_BOSS_RESULT_PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // localStorage unavailable: nothing to clean
  }
}
