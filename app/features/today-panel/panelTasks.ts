import { getDayIndexUTC, getWeekDates, getWeekIdUTC } from "@/app/lib/types";
import type { Cell, Item, Track } from "@/app/lib/types";
import { parseDateKey } from "@/app/features/calendar/dateLabels";
import { DAY_ABBREVIATIONS } from "@/app/features/grid/gridLabels";

// Which tasks the panel lists: the ones of today and the ones left unchecked in the days
// before. Pure functions: "today" is always a parameter, a plain calendar date
// ("YYYY-MM-DD", as getTodayLocal().dateKey), so no time zone can move a task to
// another day.

/** How many days back an unchecked task is still listed as pending. */
export const OVERDUE_DAYS = 14;

/** A day of the grid: the column of a week. */
export interface GridDay {
  weekId: string;
  dayIndex: number; // 0 = Monday … 6 = Sunday
}

/** A task of the panel. */
export interface PanelTask {
  item: Item;
  /** The cell it is in, as last seen. */
  cell: Cell;
  track: Track;
  /** The day it is for, "YYYY-MM-DD". */
  dateKey: string;
  /** 0 = today, 1 = yesterday … OVERDUE_DAYS. */
  daysAgo: number;
}

const DAY_MS = 86_400_000;

function utcMidnight(dateKey: string): number {
  const [y, m0, d] = parseDateKey(dateKey);
  return Date.UTC(y, m0, d);
}

function toDateKey(utcDate: Date): string {
  const month = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utcDate.getUTCDate()).padStart(2, "0");
  return `${utcDate.getUTCFullYear()}-${month}-${day}`;
}

/** The calendar date `days` after `dateKey` (before it, when negative). */
export function addDays(dateKey: string, days: number): string {
  return toDateKey(new Date(utcMidnight(dateKey) + days * DAY_MS));
}

/** Where a calendar date falls in the grid. */
export function gridDayOf(dateKey: string): GridDay {
  const [y, m0, d] = parseDateKey(dateKey);
  return { weekId: getWeekIdUTC(y, m0, d), dayIndex: getDayIndexUTC(y, m0, d) };
}

/** The calendar date of a day of the grid. */
export function dateKeyOf(day: GridDay): string {
  return toDateKey(getWeekDates(day.weekId)[day.dayIndex]);
}

/** The weeks the panel needs: those of the OVERDUE_DAYS days before today, today's, and
 *  tomorrow's, where "Mañana" takes a task (another week on a Sunday). Oldest first. */
export function panelWeekIds(todayKey: string): string[] {
  const weekIds = new Set<string>();
  for (let offset = -OVERDUE_DAYS; offset <= 1; offset++) {
    weekIds.add(gridDayOf(addDays(todayKey, offset)).weekId);
  }
  return [...weekIds];
}

/** Tells a task from every other one: item ids are only unique within their cell. */
export const taskKey = (cellId: string, itemId: string): string => `${cellId}:${itemId}`;

/** Tasks not to list, by taskKey: the ones on their way to another day. */
type Hidden = Readonly<Record<string, true>>;

/** The tasks of the cells of `tracks` that are `daysAgo` days old at most (and at least
 *  `fromDaysAgo`), in the order of `cells`. Only the tracks given count, and none that is
 *  archived: the cells of an archived track stay in their weeks. */
function tasksOfDays(
  cells: Iterable<Cell>,
  tracks: readonly Track[],
  todayKey: string,
  [fromDaysAgo, toDaysAgo]: [number, number],
  hidden: Hidden
): PanelTask[] {
  const today = utcMidnight(todayKey);
  const trackById = new Map(tracks.filter((track) => !track.archivedAt).map((track) => [track.id, track]));
  const tasks: PanelTask[] = [];
  for (const cell of cells) {
    const track = trackById.get(cell.trackId);
    if (!track || !cell.items?.length) continue;
    const dateKey = dateKeyOf(cell);
    const daysAgo = Math.round((today - utcMidnight(dateKey)) / DAY_MS);
    if (daysAgo < fromDaysAgo || daysAgo > toDaysAgo) continue;
    for (const item of cell.items) {
      if (!hidden[taskKey(cell.id, item.id)]) tasks.push({ item, cell, track, dateKey, daysAgo });
    }
  }
  return tasks;
}

/** Position of each track in the grid. */
const trackOrder = (tracks: readonly Track[]) => new Map(tracks.map((track, i) => [track.id, i]));

/** Every task of today, checked or not: track by track in the order of the grid, each
 *  track's in the order of its list. */
export function selectTodayTasks(
  cells: Iterable<Cell>,
  tracks: readonly Track[],
  todayKey: string,
  hidden: Hidden = {}
): PanelTask[] {
  const order = trackOrder(tracks);
  // Stable: the tasks of a cell keep the order of its list.
  return tasksOfDays(cells, tracks, todayKey, [0, 0], hidden).sort(
    (a, b) => order.get(a.track.id)! - order.get(b.track.id)!
  );
}

/** The tasks left unchecked in the OVERDUE_DAYS days before today: the newest day first,
 *  and within a day as selectTodayTasks orders them. Today's are never among them. */
export function selectOverdueTasks(
  cells: Iterable<Cell>,
  tracks: readonly Track[],
  todayKey: string,
  hidden: Hidden = {}
): PanelTask[] {
  const order = trackOrder(tracks);
  return tasksOfDays(cells, tracks, todayKey, [1, OVERDUE_DAYS], hidden)
    .filter((task) => !task.item.done)
    .sort((a, b) => a.daysAgo - b.daysAgo || order.get(a.track.id)! - order.get(b.track.id)!);
}

/** The day a pending task was for, as the panel labels it: "Ayer", "Lun 21". The window
 *  is two weeks long, so the day of the month tells two Mondays apart. */
export function formatOverdueDay(dateKey: string, todayKey: string): string {
  if (addDays(dateKey, 1) === todayKey) return "Ayer";
  const [, , day] = parseDateKey(dateKey);
  const abbreviation = DAY_ABBREVIATIONS[gridDayOf(dateKey).dayIndex];
  return `${abbreviation[0].toUpperCase()}${abbreviation.slice(1)} ${day}`;
}

/** The cell of a track on a day, out of `cells` (by id). Without a row the day is empty:
 *  only true if `cells` holds every cell of that week. */
export function cellOn(cells: Readonly<Record<string, Cell>>, trackId: string, day: GridDay): Cell {
  const id = `${trackId}_${day.weekId}_${day.dayIndex}`;
  return cells[id] ?? { id, trackId, weekId: day.weekId, dayIndex: day.dayIndex, status: "empty" };
}

/** What the folded panel says of what is left: "2 por hacer hoy · 3 pendientes". */
export function panelSummary(toDoToday: number, overdue: number): string {
  const today = toDoToday === 0 ? "Nada por hacer hoy" : `${toDoToday} por hacer hoy`;
  if (overdue === 0) return today;
  return `${today} · ${overdue === 1 ? "1 pendiente" : `${overdue} pendientes`}`;
}
