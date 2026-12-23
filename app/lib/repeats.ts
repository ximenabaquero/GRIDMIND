import type { Cell, Item, RepeatRule, Track, TrackConfig } from "./types";
import { getWeekDates } from "./types";
import { nextCellStatus } from "./cellStatus";
import { nanoid } from "./nanoid";
import { filesOf } from "./taskFiles";

// Tasks "en bucle": a rule of a track (TrackConfig.repeats) gives one task on each of its
// days, every week.
//
// The task of a day is an ordinary item of that day's checklist, told from the others
// only by its id: the rule and the date (instanceId). So everything that lists, checks,
// moves or counts tasks works with them as they are.
//
// ONE function, planDay, says what the list of a day should be, from the list it has and
// the rules. Whoever calls it decides what to do with the answer:
//  · A day that has arrived (today, and the earlier days of this week): it is stored
//    (app/store/repeatSync.ts). Left unchecked, it is pending like any other task.
//  · A day to come: it is only shown (projectCells), and stored with the first change the
//    user makes to that day. Nothing is written just by looking at a week.
//  · A week before this one: never touched. A week the app wasn't opened in gets none.

/** How many earlier texts a rule remembers. */
const MAX_WAS = 5;

const INSTANCE_ID = /^rep-([A-Za-z0-9]+)-(\d{4})(\d{2})(\d{2})$/;

const NO_RULES: readonly RepeatRule[] = [];
const NO_ITEMS: Item[] = [];

/** The id of the task a rule gives a day ("YYYY-MM-DD"). */
export function instanceId(ruleId: string, dateKey: string): string {
  return `rep-${ruleId}-${dateKey.split("-").join("")}`;
}

/** The rule and the day a task was given by; null for one the user wrote. */
export function repeatOf(itemId: string): { ruleId: string; dateKey: string } | null {
  const match = INSTANCE_ID.exec(itemId);
  return match ? { ruleId: match[1], dateKey: `${match[2]}-${match[3]}-${match[4]}` } : null;
}

/** A day of a track, and the day it is seen from. All plain dates, "YYYY-MM-DD". */
export interface PlanDay {
  dateKey: string;
  dayIndex: number; // 0 = Monday … 6 = Sunday
  todayKey: string;
}

/** The calendar dates of a week, Monday first. */
export function weekDateKeys(weekId: string): string[] {
  return getWeekDates(weekId).map((date) => date.toISOString().slice(0, 10));
}

/** Whether a track has a checklist per day: the only ones with tasks "en bucle". Legacy
 *  configs may still say kind "practice" (see ActivityModal's config normalization). */
export function isTaskTrack(track: Pick<Track, "config" | "archivedAt">): boolean {
  const kind: string = track.config.kind;
  return !track.archivedAt && kind !== "session-based" && kind !== "practice";
}

/** The rules of a track: none for one without checklists. */
export function repeatsOf(track: Pick<Track, "config" | "archivedAt">): readonly RepeatRule[] {
  return isTaskTrack(track) ? track.config.repeats ?? NO_RULES : NO_RULES;
}

/** What the list of a day should be. Returns `items` itself when it is already that.
 *
 *  · Every rule that gives a task that day has it: one that is missing is added at the
 *    end, unchecked. Not the ones the user took away (RepeatRule.skips).
 *  · From today on the day follows the rules as they are now (followRules).
 *  · In a day that has passed nothing goes: what is pending there was pending then.
 *
 *  Only the task a rule gave *this* day counts as its own. One moved here from another
 *  day keeps the id of that day, and is left alone. */
export function planDay(items: Item[], day: PlanDay, rules: readonly RepeatRule[]): Item[] {
  const next = followRules(items, day, rules);
  const missing = rules.filter(
    (rule) => givesTask(rule, day) && !next.some((item) => item.id === instanceId(rule.id, day.dateKey))
  );
  if (missing.length === 0) return next;
  return [...next, ...missing.map((rule) => ({ id: instanceId(rule.id, day.dateKey), text: rule.text, done: false }))];
}

/** `items` without what the rules no longer give a day, from today on: an unchecked task of
 *  a rule that was stopped, or that no longer has that day, goes, and one still called as
 *  the rule was before takes its new text. A checked one never changes, and one with files
 *  stays as it is: taking it away would leave them in the bucket with nothing pointing at
 *  them. Nothing is added. Returns `items` itself when it is already that. */
export function followRules(items: Item[], day: PlanDay, rules: readonly RepeatRule[]): Item[] {
  if (day.dateKey < day.todayKey) return items;
  const kept: Item[] = [];
  let changed = false;
  for (const item of items) {
    const from = item.done ? null : repeatOf(item.id);
    if (!from || from.dateKey !== day.dateKey) {
      kept.push(item);
      continue;
    }
    const rule = rules.find((r) => r.id === from.ruleId);
    if (!rule || !rule.days.includes(day.dayIndex)) {
      if (filesOf(item).length > 0) kept.push(item);
      else changed = true;
    } else if (item.text !== rule.text && rule.was?.includes(item.text)) {
      kept.push({ ...item, text: rule.text });
      changed = true;
    } else {
      kept.push(item);
    }
  }
  return changed ? kept : items;
}

function givesTask(rule: RepeatRule, day: Pick<PlanDay, "dateKey" | "dayIndex">): boolean {
  return rule.days.includes(day.dayIndex) && day.dateKey >= rule.start && !rule.skips?.includes(day.dateKey);
}

/** A day whose list is not what planDay says. */
export interface PlannedDay {
  /** The day as it is: its cell, or an empty one for a day without a row. */
  cell: Cell;
  day: PlanDay;
  rules: readonly RepeatRule[];
  /** The list it should have. */
  items: Item[];
}

/** The days of a week that planDay changes, among those `wanted`, for the task tracks of
 *  `tracks`. `cells`: the cells of that week, by id; a day without one is an empty day, so
 *  they have to be all of them. */
export function planWeek(
  tracks: readonly Track[],
  weekId: string,
  cells: Readonly<Record<string, Cell>>,
  todayKey: string,
  wanted: (day: PlanDay) => boolean
): PlannedDay[] {
  const planned: PlannedDay[] = [];
  const dateKeys = weekDateKeys(weekId);
  for (const track of tracks) {
    if (!isTaskTrack(track)) continue;
    const rules = repeatsOf(track);
    for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
      const day: PlanDay = { dateKey: dateKeys[dayIndex], dayIndex, todayKey };
      if (!wanted(day)) continue;
      const id = `${track.id}_${weekId}_${dayIndex}`;
      const cell: Cell = cells[id] ?? { id, trackId: track.id, weekId, dayIndex, status: "empty" };
      const current = cell.items ?? NO_ITEMS;
      const items = planDay(current, day, rules);
      if (items !== current) planned.push({ cell, day, rules, items });
    }
  }
  return planned;
}

/** A cell with another list. Its status follows from the list, as in any other change of
 *  a checklist (app/lib/cellStatus.ts). */
export function cellWithItems(cell: Cell, items: Item[]): Cell {
  const status = nextCellStatus("task-based", cell.status, { type: "items", items }) ?? cell.status;
  return { ...cell, items, status, completedAt: status === "done" ? cell.completedAt : undefined };
}

/** `cells` with the days to come of `weekIds` as the rules leave them: what a week or a
 *  month shows before those days are stored. Returns `cells` itself if nothing changes.
 *  `cells` has to hold every cell of those weeks. `skip`: cells to leave as they are. */
export function projectCells(
  cells: Readonly<Record<string, Cell>>,
  tracks: readonly Track[],
  weekIds: Iterable<string>,
  todayKey: string,
  skip?: (cellId: string) => boolean
): Readonly<Record<string, Cell>> {
  let next: Record<string, Cell> | null = null;
  for (const weekId of weekIds) {
    for (const { cell, items } of planWeek(tracks, weekId, cells, todayKey, (day) => day.dateKey > todayKey)) {
      if (skip?.(cell.id)) continue;
      next ??= { ...cells };
      next[cell.id] = cellWithItems(cell, items);
    }
  }
  return next ?? cells;
}

// ─── The rules ───────────────────────────────────────────────────────────────

const inOrder = (days: readonly number[]): number[] =>
  [...new Set(days)].filter((day) => day >= 0 && day <= 6).sort((a, b) => a - b);

/** A new rule. `start`: the first day it gives a task, "YYYY-MM-DD". */
export function newRule(text: string, days: readonly number[], start: string): RepeatRule {
  return { id: nanoid(8), text: text.trim(), days: inOrder(days), start };
}

/** A rule with another text or other days; `rule` itself if they are the ones it has.
 *  With other days it starts again today: a day added now gives nothing for the days that
 *  have passed. Its text is remembered, so the tasks to come that still have it take the
 *  new one (planDay). */
export function changeRule(
  rule: RepeatRule,
  change: { text: string; days: readonly number[] },
  todayKey: string
): RepeatRule {
  const text = change.text.trim();
  const days = inOrder(change.days);
  const sameDays = days.length === rule.days.length && days.every((day, i) => day === rule.days[i]);
  if (text === rule.text && sameDays) return rule;

  const was = [...(rule.was ?? []), rule.text].filter((old) => old !== text).slice(-MAX_WAS);
  const next: RepeatRule = { ...rule, text, days, start: sameDays || rule.start > todayKey ? rule.start : todayKey };
  if (was.length > 0) next.was = was;
  else delete next.was;
  return next;
}

/** The rules once the user has taken the tasks of `ruleIds` away from a day: those rules
 *  don't give it again. `rules` itself if none of them gives one that day.
 *  `keepFrom`: skips before that date are dropped, their weeks are never planned again. */
export function skipDay(
  rules: readonly RepeatRule[],
  ruleIds: readonly string[],
  day: Pick<PlanDay, "dateKey" | "dayIndex">,
  keepFrom: string
): readonly RepeatRule[] {
  if (!rules.some((rule) => ruleIds.includes(rule.id) && givesTask(rule, day))) return rules;
  return rules.map((rule) =>
    ruleIds.includes(rule.id) && givesTask(rule, day)
      ? { ...rule, skips: [...(rule.skips ?? []).filter((date) => date >= keepFrom), day.dateKey] }
      : rule
  );
}

/** The rules whose task of `dateKey` is in `before` and not in `after`. */
export function removedRepeats(before: readonly Item[] | undefined, after: readonly Item[], dateKey: string): string[] {
  const ruleIds: string[] = [];
  for (const item of before ?? []) {
    const from = repeatOf(item.id);
    if (from?.dateKey === dateKey && !after.some((other) => other.id === item.id)) ruleIds.push(from.ruleId);
  }
  return ruleIds;
}

/** A config with these rules, or with none. */
export function withRepeats(config: TrackConfig, repeats: readonly RepeatRule[] | undefined): TrackConfig {
  const next = { ...config };
  if (repeats?.length) next.repeats = [...repeats];
  else delete next.repeats;
  return next;
}

/** The config a form built, with the rules the track has now: a form doesn't edit them,
 *  and they may have changed since it opened. A track that stops having checklists loses
 *  them. */
export function keepRepeats(config: TrackConfig, current: TrackConfig | undefined): TrackConfig {
  const kind: string = config.kind;
  return withRepeats(config, kind === "session-based" || kind === "practice" ? undefined : current?.repeats);
}
