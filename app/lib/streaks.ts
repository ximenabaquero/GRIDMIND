import type { Cell, Track } from "./types";
import { offsetWeek } from "./types";
import { overlayCells } from "./cellOverlay";

/** Finished weeks the backward walk looks at, at most (the current week aside). */
export const STREAK_MAX_WEEKS = 52;

/** Done cells per weekId. */
export type DoneCountsByWeek = Record<string, number>;

/** What a streak needs to know about a done cell. */
export interface DoneCell {
  trackId: string;
  weekId: string;
}

/** The done cells of a history, by cell id. */
export type DoneCellIndex = Readonly<Record<string, DoneCell>>;

export function computeStreak(
  cells: Cell[],
  weeklyTarget: number,
  currentWeekId: string
): number {
  // Count done cells per weekId
  const doneCounts: DoneCountsByWeek = {};
  for (const cell of cells) {
    if (cell.status === "done") {
      doneCounts[cell.weekId] = (doneCounts[cell.weekId] ?? 0) + 1;
    }
  }
  return computeStreakFromCounts(doneCounts, weeklyTarget, currentWeekId);
}

/** The streak rules, on done cells already counted per week (computeStreak). */
export function computeStreakFromCounts(
  doneCounts: Readonly<DoneCountsByWeek>,
  weeklyTarget: number,
  currentWeekId: string
): number {
  if (weeklyTarget <= 0) return 0;

  // Walk backward from the last finished week (the one before the current
  // week), counting consecutive successes. A week with no data counts as a
  // miss, so inactive weeks break the streak.
  let streak = 0;
  let probe = offsetWeek(currentWeekId, -1);

  for (let i = 0; i < STREAK_MAX_WEEKS; i++) {
    const done = doneCounts[probe] ?? 0;
    if (done >= weeklyTarget) {
      streak++;
      probe = offsetWeek(probe, -1);
    } else {
      break;
    }
  }

  // The current week is still in progress: count it once it has reached the
  // target, but don't break the streak while it hasn't yet.
  if ((doneCounts[currentWeekId] ?? 0) >= weeklyTarget) streak++;

  return streak;
}

/** Oldest week that can change a streak whose current week is `currentWeekId`:
 *  the walk never looks further back, so older history needn't be read. */
export function streakWindowStart(currentWeekId: string): string {
  return offsetWeek(currentWeekId, -STREAK_MAX_WEEKS);
}

/** Index of done cells read from the database (see getDoneCellsSince). */
export function indexDoneCells(cells: Iterable<DoneCell & { id: string }>): DoneCellIndex {
  const index: Record<string, DoneCell> = {};
  for (const { id, trackId, weekId } of cells) index[id] = { trackId, weekId };
  return index;
}

const doneCellOf = (cell: Pick<Cell, "trackId" | "weekId" | "status">): DoneCell | null =>
  cell.status === "done" ? { trackId: cell.trackId, weekId: cell.weekId } : null;

const sameDoneCell = (a: DoneCell, b: DoneCell) => a.trackId === b.trackId && a.weekId === b.weekId;

/** Applies the latest state of `cells` to `index`: a done cell is added, a cell
 *  with any other status is removed. Returns `index` itself when nothing changes. */
export function applyCellsToDoneIndex(
  index: DoneCellIndex,
  cells: Iterable<Pick<Cell, "id" | "trackId" | "weekId" | "status">>
): DoneCellIndex {
  return overlayCells(index, cells, doneCellOf, sameDoneCell);
}

/** Streak per track id: computeStreak's rules, on the done-cell index. */
export function computeStreaks(
  index: DoneCellIndex,
  tracks: readonly Pick<Track, "id" | "weeklyTarget">[],
  currentWeekId: string
): Record<string, number> {
  const countsByTrack: Record<string, DoneCountsByWeek> = {};
  for (const { trackId, weekId } of Object.values(index)) {
    const counts = (countsByTrack[trackId] ??= {});
    counts[weekId] = (counts[weekId] ?? 0) + 1;
  }
  const streaks: Record<string, number> = {};
  for (const track of tracks) {
    streaks[track.id] = computeStreakFromCounts(countsByTrack[track.id] ?? {}, track.weeklyTarget, currentWeekId);
  }
  return streaks;
}
