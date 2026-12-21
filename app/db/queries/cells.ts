import { supabase } from "@/app/lib/supabase";
import { getUserId } from "./_auth";
import type { Cell, CellStatus, Session, Item, Reflection } from "@/app/lib/types";

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Derives a cell status from its checklist items:
 *  all done → "done", some done → "in-progress", none/empty → "empty"
 *  (a "ghost" cell with no items stays "ghost"). */
export function deriveItemStatus(items: Item[], prevStatus: CellStatus): CellStatus {
  if (items.length === 0) return prevStatus === "ghost" ? "ghost" : "empty";
  if (items.every((i) => i.done)) return "done";
  if (items.some((i) => i.done)) return "in-progress";
  return "empty";
}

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
    items:
      (row.items as Item[] | undefined) ??
      (row.tasks as Item[] | undefined) ??
      undefined,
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

type CellWrite = (
  payload: Record<string, unknown>
) => PromiseLike<{ error: { code?: string; message?: string } | null }>;

/** Runs a write on `cells`, retrying without the `items` column on legacy
 *  schemas that only have `tasks`. */
async function writeCellRow(data: Record<string, unknown>, write: CellWrite): Promise<void> {
  const { error } = await write(data);
  if (!error) return;

  const message = String(error.message ?? "");
  if (message.includes("Could not find the 'items' column") || error.code === "PGRST204") {
    const fallback = { ...data };
    delete fallback.items;
    const { error: fallbackError } = await write(fallback);
    if (fallbackError) throw fallbackError;
    return;
  }

  throw error;
}

async function upsertCellRow(data: Record<string, unknown>): Promise<void> {
  await writeCellRow(data, (payload) => supabase.from("cells").upsert(payload));
}

export async function upsertCell(cell: Cell): Promise<void> {
  const userId = await getUserId();
  await upsertCellRow({
    id: cell.id,
    user_id: userId,
    track_id: cell.trackId,
    week_id: cell.weekId,
    day_index: cell.dayIndex,
    status: cell.status,
    completed_at: cell.completedAt ?? null,
    session: cell.session ?? null,
    items: cell.items ?? null,
    tasks: cell.items ?? null,
    reflection: cell.reflection ?? null,
  });
}

export async function markCellDone(
  cell: Cell,
  options?: { session?: Session; reflection?: Reflection }
): Promise<Cell> {
  const userId = await getUserId();
  const updated: Cell = {
    ...cell,
    status: "done",
    completedAt: Date.now(),
    ...(options?.session ? { session: options.session } : {}),
    ...(options?.reflection ? { reflection: options.reflection } : {}),
  };
  await upsertCellRow({
    id: updated.id,
    user_id: userId,
    track_id: updated.trackId,
    week_id: updated.weekId,
    day_index: updated.dayIndex,
    status: updated.status,
    completed_at: updated.completedAt ?? null,
    session: updated.session ?? null,
    items: updated.items ?? null,
    tasks: updated.items ?? null,
    reflection: updated.reflection ?? null,
  });
  return updated;
}

export async function markCellEmpty(cell: Cell): Promise<Cell> {
  const userId = await getUserId();
  const updated: Cell = {
    ...cell,
    status: "empty",
    completedAt: undefined,
    session: undefined,
    reflection: undefined,
  };
  await upsertCellRow({
    id: updated.id,
    user_id: userId,
    track_id: updated.trackId,
    week_id: updated.weekId,
    day_index: updated.dayIndex,
    status: "empty",
    completed_at: null,
    session: null,
    items: updated.items ?? null,
    tasks: updated.items ?? null,
    reflection: null,
  });
  return updated;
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

/** Saves a cell's checklist items without clobbering the rest of the row.
 *  The current row is read from the DB (callers may not have it, e.g. the
 *  calendar editing a week the grid isn't showing):
 *   - row exists → partial update of items/tasks, plus status/completed_at
 *     derived from the items unless `keepStatus`. session and reflection are
 *     never written.
 *   - no row → insert a new one.
 *  `keepStatus` is for session-based tracks, whose status comes from sessions. */
export async function updateCellItems(
  ref: Pick<Cell, "id" | "trackId" | "weekId" | "dayIndex">,
  items: Item[],
  options?: { keepStatus?: boolean }
): Promise<Cell> {
  const userId = await getUserId();
  const keepStatus = options?.keepStatus ?? false;

  const { data: row, error: readError } = await supabase
    .from("cells")
    .select("*")
    .eq("user_id", userId)
    .eq("id", ref.id)
    .maybeSingle();
  if (readError) throw readError;

  if (row) {
    const existing = rowToCell(row);
    const patch: Record<string, unknown> = { items, tasks: items };
    let status = existing.status;
    let completedAt = existing.completedAt;
    if (!keepStatus) {
      status = deriveItemStatus(items, existing.status);
      completedAt = status === "done" ? existing.completedAt ?? Date.now() : undefined;
      patch.status = status;
      patch.completed_at = completedAt ?? null;
    }
    await writeCellRow(patch, (payload) =>
      supabase.from("cells").update(payload).eq("user_id", userId).eq("id", ref.id)
    );
    return { ...existing, items, status, completedAt };
  }

  const status = keepStatus ? "empty" : deriveItemStatus(items, "empty");
  const completedAt = status === "done" ? Date.now() : undefined;
  await writeCellRow(
    {
      id: ref.id,
      user_id: userId,
      track_id: ref.trackId,
      week_id: ref.weekId,
      day_index: ref.dayIndex,
      status,
      completed_at: completedAt ?? null,
      items,
      tasks: items,
    },
    (payload) => supabase.from("cells").insert(payload)
  );
  return { id: ref.id, trackId: ref.trackId, weekId: ref.weekId, dayIndex: ref.dayIndex, status, completedAt, items };
}
