import { supabase } from "@/app/lib/supabase";
import { getUserId } from "./_auth";
import type { Cell, CellStatus, Session, Item, Reflection } from "@/app/lib/types";

// ─── Mappers ────────────────────────────────────────────────────────────────

function rowToCell(row: Record<string, unknown>): Cell {
  return {
    id: row.id as string,
    trackId: row.track_id as string,
    weekId: row.week_id as string,
    dayIndex: row.day_index as number,
    status: row.status as CellStatus,
    completedAt: (row.completed_at as number) ?? undefined,
    session: (row.session as Session) ?? undefined,
    // The code reads and writes only `items`. Rows from before that column
    // existed may still have their list only in the legacy `tasks` column:
    // read it while the column is there (select * returns it until the
    // migration 20261221_03 drops it; 20261221_02 copies it into `items`).
    items: (row.items as Item[] | null | undefined) ?? (row.tasks as Item[] | null | undefined) ?? undefined,
    reflection: (row.reflection as Reflection) ?? undefined,
  };
}

// ─── Queries ────────────────────────────────────────────────────────────────

export async function getCellsForWeek(weekId: string): Promise<Cell[]> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("cells")
    .select("*")
    .eq("user_id", userId)
    .eq("week_id", weekId);
  if (error) throw error;
  return (data ?? []).map(rowToCell);
}

export async function getCellsForWeeks(weekIds: string[]): Promise<Cell[]> {
  if (weekIds.length === 0) return [];
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("cells")
    .select("*")
    .eq("user_id", userId)
    .in("week_id", weekIds);
  if (error) throw error;
  return (data ?? []).map(rowToCell);
}

/** Supabase's default "max rows" per request: a longer result comes in pages. */
const PAGE_SIZE = 1000;

/** The done cells of `trackIds` from week `sinceWeekId` on, with only what a
 *  streak needs. One request for all the tracks; only a history longer than
 *  PAGE_SIZE rows takes more (pages in id order, so they don't overlap).
 *  ISO week ids ("YYYY-Www") sort correctly as strings, so gte() works cross-year. */
export async function getDoneCellsSince(
  trackIds: string[],
  sinceWeekId: string
): Promise<{ id: string; trackId: string; weekId: string }[]> {
  if (trackIds.length === 0) return [];
  const userId = await getUserId();
  const cells: { id: string; trackId: string; weekId: string }[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("cells")
      .select("track_id,week_id,day_index")
      .eq("user_id", userId)
      .eq("status", "done")
      .in("track_id", trackIds)
      .gte("week_id", sinceWeekId)
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = (data ?? []) as { track_id: string; week_id: string; day_index: number }[];
    for (const row of rows) {
      cells.push({
        id: `${row.track_id}_${row.week_id}_${row.day_index}`,
        trackId: row.track_id,
        weekId: row.week_id,
      });
    }
    if (rows.length < PAGE_SIZE) return cells;
  }
}

/** Which cell a write is for. */
export type CellRef = Pick<Cell, "id" | "trackId" | "weekId" | "dayIndex">;

// Every write below is ONE atomic statement, so two saves of the same cell
// (two taps, two tabs, a slow network) can't collide on an insert or undo
// each other's columns, and none needs to read the row first. (The reflection
// of a day without a row takes two.)

/** Saves a completion (or any change whose values are all known here) as one
 *  upsert on id that only sends the columns it changes: on an existing row,
 *  the columns left out keep their stored value (a session save and a day
 *  marked as done keep the checklist; the reflection is only written when
 *  there is one); on a new row they take their default.
 *  `null` in session or reflection erases the stored one (unmarking a day).
 *  Returns the row as stored. */
export async function upsertCellFields(
  ref: CellRef,
  fields: {
    status: CellStatus;
    completedAt: number | null;
    items?: Item[];
    session?: Session | null;
    reflection?: Reflection | null;
  }
): Promise<Cell> {
  const userId = await getUserId();
  const row: Record<string, unknown> = {
    id: ref.id,
    user_id: userId,
    track_id: ref.trackId,
    week_id: ref.weekId,
    day_index: ref.dayIndex,
    status: fields.status,
    completed_at: fields.completedAt,
  };
  if (fields.items !== undefined) row.items = fields.items;
  if (fields.session !== undefined) row.session = fields.session;
  if (fields.reflection !== undefined) row.reflection = fields.reflection;

  const { data, error } = await supabase
    .from("cells")
    .upsert(row, { onConflict: "id" })
    .select()
    .single();
  if (error) throw error;
  return rowToCell(data);
}

/** Marks days as done, but only the ones without a row: one insert … on conflict do
 *  nothing. A day the user has touched has a row, even one they unmarked, and stays as it
 *  is whatever it holds. Returns the days it marked. */
export async function insertDoneCells(days: readonly (CellRef & { completedAt: number })[]): Promise<Cell[]> {
  if (days.length === 0) return [];
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("cells")
    .upsert(
      days.map((day) => ({
        id: day.id,
        user_id: userId,
        track_id: day.trackId,
        week_id: day.weekId,
        day_index: day.dayIndex,
        status: "done",
        completed_at: day.completedAt,
      })),
      { onConflict: "id", ignoreDuplicates: true }
    )
    .select();
  if (error) throw error;
  return (data ?? []).map(rowToCell);
}

/** Saves a cell's checklist through the Postgres function save_cell_items
 *  (supabase/migrations/20261221_04_cells_atomic_writes.sql): one insert …
 *  on conflict do update of items and status only, so session and reflection
 *  are never touched. It is a function rather than an upsert because two
 *  values depend on the stored row: `status` null keeps the stored status
 *  (session-based tracks, whose status comes from sessions), and a cell that
 *  is already done keeps its first completed_at. The status itself comes
 *  from the caller. Returns the row as stored. */
export async function saveCellItems(
  ref: CellRef,
  items: Item[],
  status: CellStatus | null
): Promise<Cell> {
  // The function takes the user from the request's token (auth.uid()); this
  // only fails early, and clearly, without a session.
  await getUserId();
  const { data, error } = await supabase.rpc("save_cell_items", {
    p_id: ref.id,
    p_track_id: ref.trackId,
    p_week_id: ref.weekId,
    p_day_index: ref.dayIndex,
    p_items: items,
    p_status: status,
    p_completed_at: Date.now(),
  });
  if (error) throw error;
  return rowToCell(data as Record<string, unknown>);
}

/** Saves only the reflection of a cell (null erases it): its status, its completed_at and
 *  its checklist keep whatever they have, also if another device changed them. That is why
 *  it isn't an upsert, which needs a status for a new row: only a day without a row gets
 *  one, empty. Returns the row as stored. */
export async function saveCellReflection(ref: CellRef, reflection: Reflection | null): Promise<Cell> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("cells")
    .update({ reflection })
    .eq("user_id", userId)
    .eq("id", ref.id)
    .select();
  if (error) throw error;
  if (data.length > 0) return rowToCell(data[0]);
  return upsertCellFields(ref, { status: "empty", completedAt: null, reflection });
}

export async function ghostifyWeek(weekId: string): Promise<void> {
  const userId = await getUserId();
  const { error } = await supabase
    .from("cells")
    .update({ status: "ghost" })
    .eq("user_id", userId)
    .eq("week_id", weekId)
    .eq("status", "empty");
  if (error) throw error;
}

/** Ghostifies every empty cell from any week strictly before `currentWeekId`.
 *  ISO week IDs ("YYYY-Www") sort correctly as strings, so lt() works cross-year. */
export async function ghostifyAllPastWeeks(currentWeekId: string): Promise<void> {
  const userId = await getUserId();
  const { error } = await supabase
    .from("cells")
    .update({ status: "ghost" })
    .eq("user_id", userId)
    .lt("week_id", currentWeekId)
    .eq("status", "empty");
  if (error) throw error;
}
