import { create } from "zustand";
import type { Cell } from "@/app/lib/types";

/** task: a task was done. day: a day of this week was completed, which takes a point of
 *  the boss's HP. */
export type BossHitKind = "task" | "day";

/** How long the boss shows a hit. */
export const BOSS_HIT_MS = 900;

interface BossHitState {
  /** The hits taken since the page opened: a new number starts the animation again. */
  count: number;
  /** The hit being shown, if any. */
  kind: BossHitKind | null;
}

/** The blows the weekly boss takes as the user gets things done. Only for show: the fight
 *  itself is counted from the week's cells (app/lib/bossResults.ts). */
export const useBossHits = create<BossHitState>(() => ({ count: 0, kind: null }));

let timer: ReturnType<typeof setTimeout> | undefined;

/** The boss takes a hit, and shows it for a moment. */
export function bossHit(kind: BossHitKind): void {
  clearTimeout(timer);
  useBossHits.setState((s) => ({ count: s.count + 1, kind }));
  timer = setTimeout(() => useBossHits.setState({ kind: null }), BOSS_HIT_MS);
}

/** What a change of a day does to the boss: completing the day is the hard blow, a task
 *  that was there and is now done is a lighter one. Adding, erasing, moving or unchecking
 *  tasks does nothing to it. */
export function hitOf(before: Pick<Cell, "status" | "items">, after: Pick<Cell, "status" | "items">): BossHitKind | null {
  if (after.status === "done" && before.status !== "done") return "day";
  const pending = new Set((before.items ?? []).filter((item) => !item.done).map((item) => item.id));
  return (after.items ?? []).some((item) => item.done && pending.has(item.id)) ? "task" : null;
}

/** How badly the fight goes for the boss: 0 fine, 1 half its HP gone, 2 a quarter left. */
export function bossStrain(hp: number, total: number): 0 | 1 | 2 {
  if (total <= 0 || hp <= 0) return 0;
  return hp * 4 <= total ? 2 : hp * 2 <= total ? 1 : 0;
}

/** For tests. */
export function resetBossHits(): void {
  clearTimeout(timer);
  useBossHits.setState({ count: 0, kind: null });
}
