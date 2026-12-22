import { getWeekDates } from "@/app/lib/types";
import type {
  BossResult,
  BossTier,
  CellStatus,
  Item,
  Reflection,
  Session,
  TrackConfig,
  TrackType,
} from "@/app/lib/types";

// What an export contains, and how the rows of the database become it. Pure: no Supabase
// and no browser in here (see __tests__).
//
// The files don't carry the rows as they are stored (snake_case columns) but the app's own
// model (app/lib/types.ts): the same names the code uses, with the legacy `tasks` column
// already folded into `items`. Each field is copied by name, so `user_id` and any column
// added to a table later stay out until they are listed here. Dates stay as stored:
// milliseconds (Date.now()).

/** A row as Supabase returns it. */
export type DbRow = Record<string, unknown>;

/** The rows of the signed-in user, as read from the three tables. */
export interface ExportRows {
  tracks: DbRow[];
  cells: DbRow[];
  bossResults: DbRow[];
}

/** A track, archived ones included. Every key is always there: null when it has no value. */
export interface ExportedTrack {
  id: string;
  name: string;
  type: TrackType | null;
  color: string;
  icon: string;
  weeklyTarget: number;
  order: number;
  /** As stored: older tracks may still have the legacy flat shape. */
  config: TrackConfig;
  createdAt: number;
  archivedAt: number | null;
}

/** One day of a track. Every key is always there: null when it has no value. */
export interface ExportedCell {
  id: string;
  trackId: string;
  weekId: string;
  dayIndex: number;
  /** The calendar date of weekId + dayIndex, "YYYY-MM-DD". Derived, for whoever reads the
   *  file: the app only stores the ISO week and the day. null if those aren't valid. */
  date: string | null;
  status: CellStatus;
  completedAt: number | null;
  items: Item[] | null;
  session: Session | null;
  reflection: Reflection | null;
}

export interface ExportData {
  tracks: ExportedTrack[];
  cells: ExportedCell[];
  bossResults: BossResult[];
}

const WEEK_ID = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

/** "2026-W51" + 5 → "2026-12-19". null when the week or the day isn't a valid one. */
export function cellDateKey(weekId: string, dayIndex: number): string | null {
  if (!WEEK_ID.test(weekId) || !Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 6) return null;
  // The dates of a week are UTC midnights: their ISO string starts with the calendar date.
  return getWeekDates(weekId)[dayIndex].toISOString().slice(0, 10);
}

function toExportedTrack(row: DbRow): ExportedTrack {
  return {
    id: row.id as string,
    name: row.name as string,
    type: (row.type as TrackType | null | undefined) ?? null,
    color: row.color as string,
    icon: row.icon as string,
    weeklyTarget: row.weekly_target as number,
    order: row.order as number,
    config: row.config as TrackConfig,
    createdAt: row.created_at as number,
    archivedAt: (row.archived_at as number | null | undefined) ?? null,
  };
}

function toExportedCell(row: DbRow): ExportedCell {
  const weekId = row.week_id as string;
  const dayIndex = row.day_index as number;
  return {
    id: row.id as string,
    trackId: row.track_id as string,
    weekId,
    dayIndex,
    date: cellDateKey(weekId, dayIndex),
    status: row.status as CellStatus,
    completedAt: (row.completed_at as number | null | undefined) ?? null,
    // Rows from before `items` existed may still have their list only in the legacy
    // `tasks` column (see rowToCell in app/db/queries/cells.ts).
    items: (row.items as Item[] | null | undefined) ?? (row.tasks as Item[] | null | undefined) ?? null,
    session: (row.session as Session | null | undefined) ?? null,
    reflection: (row.reflection as Reflection | null | undefined) ?? null,
  };
}

function toExportedBossResult(row: DbRow): BossResult {
  return {
    weekId: row.week_id as string,
    pct: row.pct as number,
    tier: row.tier as BossTier,
    doneCells: row.done_cells as number,
    totalTarget: row.total_target as number,
    resolvedAt: row.resolved_at as number,
    seenAt: (row.seen_at as number | null | undefined) ?? null,
  };
}

/** Code-unit order, the same on every device (localeCompare depends on the language). */
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The rows as the app's model, in a fixed order whatever order they were read in: the
 *  tracks as the grid lists them, the cells by day (ISO week ids sort as text, across
 *  years too) and then by track, the boss results by week. */
export function toExportData(rows: ExportRows): ExportData {
  const tracks = rows.tracks
    .map(toExportedTrack)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt || compareText(a.id, b.id));
  const trackPosition = new Map(tracks.map((track, i) => [track.id, i]));
  const position = (cell: ExportedCell) => trackPosition.get(cell.trackId) ?? tracks.length;
  const cells = rows.cells
    .map(toExportedCell)
    .sort(
      (a, b) =>
        compareText(a.weekId, b.weekId) ||
        a.dayIndex - b.dayIndex ||
        position(a) - position(b) ||
        compareText(a.id, b.id)
    );
  const bossResults = rows.bossResults.map(toExportedBossResult).sort((a, b) => compareText(a.weekId, b.weekId));
  return { tracks, cells, bossResults };
}
