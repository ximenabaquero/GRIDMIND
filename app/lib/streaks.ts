import type { Cell } from "./types";
import { offsetWeek } from "./types";

export function computeStreak(
  cells: Cell[],
  weeklyTarget: number,
  currentWeekId: string
): number {
  if (weeklyTarget <= 0) return 0;

  // Count done cells per weekId
  const doneCounts: Record<string, number> = {};
  for (const cell of cells) {
    if (cell.status === "done") {
      doneCounts[cell.weekId] = (doneCounts[cell.weekId] ?? 0) + 1;
    }
  }

  // Walk backward from the last finished week (the one before the current
  // week), counting consecutive successes. A week with no data counts as a
  // miss, so inactive weeks break the streak.
  let streak = 0;
  let probe = offsetWeek(currentWeekId, -1);

  for (let i = 0; i < 52; i++) {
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
