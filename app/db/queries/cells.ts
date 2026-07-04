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

export async function getCellsForTrack(trackId: string): Promise<Cell[]> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("cells")
    .select("*")
    .eq("user_id", userId)
    .eq("track_id", trackId);
  if (error) throw error;
  return (data ?? []).map(rowToCell);
}

async function upsertCellRow(data: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from("cells").upsert(data);
  if (!error) return;

  const message = String(error.message ?? "");
  if (message.includes("Could not find the 'items' column") || error.code === "PGRST204") {
    const fallback = { ...data };
    delete fallback.items;
    const { error: fallbackError } = await supabase.from("cells").upsert(fallback);
    if (fallbackError) throw fallbackError;
    return;
  }

  throw error;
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
  const { error } = await supabase
    .from("cells")
    .update({ status: "ghost" })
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

export async function updateCellItems(cell: Cell, items: Item[]): Promise<Cell> {
  const userId = await getUserId();
  const status = deriveItemStatus(items, cell.status);
  const completedAt =
    status === "done" ? cell.completedAt ?? Date.now() : undefined;
  const updated: Cell = { ...cell, items, status, completedAt };
  await upsertCellRow({
    id: updated.id,
    user_id: userId,
    track_id: updated.trackId,
    week_id: updated.weekId,
    day_index: updated.dayIndex,
    status: updated.status,
    completed_at: updated.completedAt ?? null,
    session: updated.session ?? null,
    items: items,
    tasks: items,
    reflection: updated.reflection ?? null,
  });
  return updated;
}
