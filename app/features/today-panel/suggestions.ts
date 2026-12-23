import { imageOf } from "@/app/lib/trackImage";
import { computeBossPct, computeBossWeek, isTrackInBossWeek } from "@/app/lib/bossResults";
import { BOSS_VICTORY_PCT } from "@/app/lib/bossTiers";
import type { Boss, Cell, Track } from "@/app/lib/types";
import { getBossForWeek } from "@/app/features/boss/bosses";
import { DAY_NAMES } from "@/app/features/calendar/dateLabels";
import { addDays, cellOn, dateKeyOf, gridDayOf } from "./panelTasks";
import type { PanelTask } from "./panelTasks";

// The panel's small suggestions: what to do next, worked out in the browser from what is
// already loaded (the panel's cells, the tracks, the streaks the grid computes). Pure
// functions: nothing is read, nothing is sent and nobody is asked, so they cost nothing.
// "Ordéname el día" (orderList.ts) is the one that asks Claude, and only on its button.

/** The most suggestions shown at once. */
export const MAX_SUGGESTIONS = 2;
/** The weekly boss is only brought up when it is this few cells from falling. */
export const BOSS_NEAR_CELLS = 3;

/** Take the pending tasks of a track to its next free day of this week. */
export interface RescheduleSuggestion {
  kind: "reschedule";
  track: Track;
  /** Its pending tasks, as the panel lists them. */
  tasks: PanelTask[];
  /** The day they would go to, "YYYY-MM-DD": from today to this week's Sunday. */
  toDate: string;
}

/** A streak that ends this week unless the track is done today. */
export interface StreakSuggestion {
  kind: "streak";
  track: Track;
  /** How long the streak is, in weeks. */
  weeks: number;
}

/** The weekly boss is about to fall. */
export interface BossSuggestion {
  kind: "boss";
  /** A track to go on with: the first one in the grid that isn't done today. */
  track: Track;
  /** Done cells still missing to beat it. */
  cellsLeft: number;
  boss: Boss;
}

export type Suggestion = RescheduleSuggestion | StreakSuggestion | BossSuggestion;

type CellsById = Readonly<Record<string, Cell>>;

/** A day with nothing in it: not started and without tasks. A done day never is: a task
 *  added to it would open it again. */
export function isFreeDay(cell: Cell): boolean {
  return (cell.status === "empty" || cell.status === "ghost") && !cell.items?.length;
}

/** The first free day of a track from today to the Sunday of today's week, as
 *  "YYYY-MM-DD". null: it has none left this week. `cells` must hold that week whole. */
export function nextFreeDay(cells: CellsById, trackId: string, todayKey: string): string | null {
  const today = gridDayOf(todayKey);
  for (let dayIndex = today.dayIndex; dayIndex <= 6; dayIndex++) {
    const day = { weekId: today.weekId, dayIndex };
    if (isFreeDay(cellOn(cells, trackId, day))) return dateKeyOf(day);
  }
  return null;
}

/** One per track that has pending tasks and a free day left this week: the track with
 *  the most pending tasks first, and among equals the one higher in the grid. */
export function rescheduleSuggestions(
  overdue: readonly PanelTask[],
  tracks: readonly Track[],
  cells: CellsById,
  todayKey: string
): RescheduleSuggestion[] {
  const byTrack = new Map<string, PanelTask[]>();
  for (const task of overdue) {
    const tasks = byTrack.get(task.track.id);
    if (tasks) tasks.push(task);
    else byTrack.set(task.track.id, [task]);
  }
  const suggestions: RescheduleSuggestion[] = [];
  // In the order of the grid, which the (stable) sort keeps among equals.
  for (const track of tracks) {
    const tasks = byTrack.get(track.id);
    const toDate = tasks ? nextFreeDay(cells, track.id, todayKey) : null;
    if (tasks && toDate) suggestions.push({ kind: "reschedule", track, tasks, toDate });
  }
  return suggestions.sort((a, b) => b.tasks.length - a.tasks.length);
}

/** The status of each day of a track in today's week, Monday first. */
function weekStatuses(cells: CellsById, trackId: string, weekId: string): Cell["status"][] {
  return Array.from({ length: 7 }, (_, dayIndex) => cellOn(cells, trackId, { weekId, dayIndex }).status);
}

/** The tracks whose streak ends this week unless they are done today: the week hasn't
 *  reached their weekly target yet, and reaching it takes every day that is left, today
 *  included. A streak with a day to spare isn't mentioned, and neither is one that can't
 *  be saved anymore. The longest streak first.
 *
 *  `streaks`: per track id, as the grid shows them (useStreaks): the finished weeks in a
 *  row that reached the target. A track that isn't in it has no streak known. */
export function streakSuggestions(
  tracks: readonly Track[],
  streaks: Readonly<Record<string, number>>,
  cells: CellsById,
  todayKey: string
): StreakSuggestion[] {
  const today = gridDayOf(todayKey);
  const atRisk: StreakSuggestion[] = [];
  for (const track of tracks) {
    const weeks = streaks[track.id] ?? 0;
    if (track.archivedAt || weeks < 1 || track.weeklyTarget <= 0) continue;
    const statuses = weekStatuses(cells, track.id, today.weekId);
    const missing = track.weeklyTarget - statuses.filter((status) => status === "done").length;
    const daysLeft = statuses.slice(today.dayIndex).filter((status) => status !== "done").length;
    if (missing > 0 && statuses[today.dayIndex] !== "done" && missing === daysLeft) {
      atRisk.push({ kind: "streak", track, weeks });
    }
  }
  return atRisk.sort((a, b) => b.weeks - a.weeks);
}

/** How many more done cells beat the boss, by the rule that settles the week
 *  (bossResults.ts). 0: it is beaten already. `totalTarget` must be > 0. */
export function cellsToBeatBoss(doneCells: number, totalTarget: number): number {
  let more = 0;
  while (computeBossPct(doneCells + more, totalTarget) < BOSS_VICTORY_PCT) more++;
  return more;
}

/** The boss of today's week, when it is 1 to BOSS_NEAR_CELLS done cells from falling,
 *  the days left of the week are enough for them, and some track isn't done today. */
export function bossSuggestion(tracks: readonly Track[], cells: CellsById, todayKey: string): BossSuggestion | null {
  const today = gridDayOf(todayKey);
  const doneCells = Object.values(cells).filter((cell) => cell.weekId === today.weekId && cell.status === "done");
  const fight = computeBossWeek(today.weekId, tracks, doneCells);
  if (!fight) return null;
  const cellsLeft = cellsToBeatBoss(fight.doneCells, fight.totalTarget);
  if (cellsLeft < 1 || cellsLeft > BOSS_NEAR_CELLS) return null;

  // The tracks of the fight, by the same rule that counts their done cells.
  const fighting = tracks.filter((track) => isTrackInBossWeek(track, today.weekId));
  const notDone = fighting.map((track) =>
    weekStatuses(cells, track.id, today.weekId).map((status) => status !== "done")
  );
  const cellsOpen = notDone.reduce((sum, days) => sum + days.slice(today.dayIndex).filter(Boolean).length, 0);
  const track = fighting.find((_, i) => notDone[i][today.dayIndex]);
  if (!track || cellsOpen < cellsLeft) return null;
  return { kind: "boss", track, cellsLeft, boss: getBossForWeek(today.weekId) };
}

export interface SuggestionInput {
  /** The pending tasks, as the panel lists them (selectOverdueTasks). */
  overdue: readonly PanelTask[];
  /** The active tracks, in the order of the grid. */
  tracks: readonly Track[];
  /** The cells of the panel's weeks, by id: today's week is whole among them. */
  cells: CellsById;
  todayKey: string;
  /** Streak per track id (useStreaks). Empty until they are known. */
  streaks: Readonly<Record<string, number>>;
  /** The tasks being taken to another day right now, if any: they stay as they were
   *  suggested until the last one arrives, and nothing else is offered to move meanwhile. */
  rescheduling?: RescheduleSuggestion | null;
}

/** What the panel suggests: MAX_SUGGESTIONS at most, none when there is nothing to say.
 *  First a move of pending tasks, then a notice (a streak at risk before the boss); when
 *  one of the two kinds has nothing, a second one of the other kind takes its place. */
export function buildSuggestions(input: SuggestionInput): Suggestion[] {
  const { overdue, tracks, cells, todayKey, streaks, rescheduling } = input;
  const moves = rescheduling ? [rescheduling] : rescheduleSuggestions(overdue, tracks, cells, todayKey);
  const notices: Suggestion[] = streakSuggestions(tracks, streaks, cells, todayKey);
  const boss = bossSuggestion(tracks, cells, todayKey);
  if (boss) notices.push(boss);
  return [moves[0], notices[0], moves[1], notices[1]]
    .filter((suggestion) => suggestion !== undefined)
    .slice(0, MAX_SUGGESTIONS);
}

// ── How they are said ────────────────────────────────────────────────────────

/** A day from today to Sunday, as it is said after "pasar" and by itself. */
function dayWords(dateKey: string, todayKey: string): { to: string; name: string } {
  if (dateKey === todayKey) return { to: "a hoy", name: "hoy" };
  if (dateKey === addDays(todayKey, 1)) return { to: "a mañana", name: "mañana" };
  const day = DAY_NAMES[gridDayOf(dateKey).dayIndex];
  return { to: `al ${day}`, name: `el ${day}` };
}

const weeksWords = (weeks: number) => (weeks === 1 ? "1 semana" : `${weeks} semanas`);

export interface SuggestionWords {
  /** An emoji that goes before it: the track's, or the boss's. */
  icon: string;
  /** The track's own picture, when it has one, to draw in place of the emoji. */
  image?: string;
  /** What it is about, said first: "Gym". */
  lead: string;
  /** The rest of the sentence, after "lead: ". */
  text: string;
  /** Its button. */
  action: string;
}

export function describeSuggestion(suggestion: Suggestion, todayKey: string): SuggestionWords {
  const { track } = suggestion;
  switch (suggestion.kind) {
    case "reschedule": {
      const one = suggestion.tasks.length === 1;
      const day = dayWords(suggestion.toDate, todayKey);
      return {
        icon: track.icon,
        image: imageOf(track),
        lead: track.name,
        text: `${one ? "1 tarea atrasada" : `${suggestion.tasks.length} tareas atrasadas`}. Su próximo día libre es ${day.name}.`,
        action: `${one ? "Pasarla" : "Pasarlas"} ${day.to}`,
      };
    }
    case "streak":
      return {
        icon: track.icon,
        image: imageOf(track),
        lead: track.name,
        text: `completa hoy o se corta tu racha de ${weeksWords(suggestion.weeks)}.`,
        action: "Abrir hoy",
      };
    case "boss": {
      const one = suggestion.cellsLeft === 1;
      return {
        icon: suggestion.boss.emoji,
        lead: "Jefe semanal",
        text: `${one ? "te falta 1 casilla" : `te faltan ${suggestion.cellsLeft} casillas`} para vencer a ${suggestion.boss.name}.`,
        action: `Abrir ${track.name}`,
      };
    }
  }
}

/** What is told once every task of a suggestion is in its new day. */
export function movedTasksMessage(suggestion: RescheduleSuggestion, todayKey: string): string {
  const { to } = dayWords(suggestion.toDate, todayKey);
  const count = suggestion.tasks.length;
  return count === 1
    ? `1 tarea de ${suggestion.track.name} pasó ${to}.`
    : `${count} tareas de ${suggestion.track.name} pasaron ${to}.`;
}
