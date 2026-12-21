import { supabase } from "@/app/lib/supabase";
import { getUserId } from "./_auth";
import type { BossResult, BossResultData, BossTier } from "@/app/lib/types";
import type { BossTrack, DoneCellRef } from "@/app/lib/bossResults";

// Table `public.boss_results` (supabase/migrations/20261221_01_boss_results.sql): one row
// per user and finished ISO week, primary key (user_id, week_id).

const RESULT_COLUMNS = "week_id, pct, tier, done_cells, total_target, resolved_at, seen_at";

/** Page size of the done-cells read. Supabase caps every response at its "Max rows"
 *  setting (1000 by default), so a bigger history is read in pages instead of being
 *  silently cut, which would turn real weeks into false defeats. */
const CELLS_PAGE_SIZE = 1000;

// ─── Mappers ────────────────────────────────────────────────────────────────

function rowToBossResult(row: Record<string, unknown>): BossResult {
  return {
    weekId: row.week_id as string,
    pct: row.pct as number,
    tier: row.tier as BossTier,
    doneCells: row.done_cells as number,
    totalTarget: row.total_target as number,
    resolvedAt: row.resolved_at as number,
    seenAt: (row.seen_at as number | null) ?? null,
  };
}

function rowToBossTrack(row: Record<string, unknown>): BossTrack {
  return {
    id: row.id as string,
    weeklyTarget: row.weekly_target as number,
    createdAt: row.created_at as number,
    archivedAt: (row.archived_at as number | null) ?? null,
  };
}

function rowToDoneCell(row: Record<string, unknown>): DoneCellRef {
  return { weekId: row.week_id as string, trackId: row.track_id as string };
}

// ─── Queries ────────────────────────────────────────────────────────────────

/** The stored results from `sinceWeekId` on (ISO week ids sort as strings, across years too). */
export async function getBossResults(sinceWeekId: string): Promise<BossResult[]> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("boss_results")
    .select(RESULT_COLUMNS)
    .eq("user_id", userId)
    .gte("week_id", sinceWeekId);
  if (error) throw error;
  return (data ?? []).map(rowToBossResult);
}

/** Every track of the user, ARCHIVED ONES INCLUDED (trackStore only holds the active
 *  ones), with just what the weekly resolution needs. */
export async function getTracksForBossHistory(): Promise<BossTrack[]> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("tracks")
    .select("id, weekly_target, created_at, archived_at")
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).map(rowToBossTrack);
}

/** The done cells of the given weeks: one query with only the two columns needed (more
 *  pages only if the server caps the rows, see CELLS_PAGE_SIZE). */
export async function getDoneCellsForWeeks(weekIds: string[]): Promise<DoneCellRef[]> {
  if (weekIds.length === 0) return [];
  const userId = await getUserId();
  const cells: DoneCellRef[] = [];
  for (;;) {
    const { data, error, count } = await supabase
      .from("cells")
      .select("week_id, track_id", { count: "exact" })
      .eq("user_id", userId)
      .eq("status", "done")
      .in("week_id", weekIds)
      .order("id", { ascending: true }) // a stable order, so the pages don't overlap
      .range(cells.length, cells.length + CELLS_PAGE_SIZE - 1);
    if (error) throw error;
    const rows = data ?? [];
    cells.push(...rows.map(rowToDoneCell));
    if (rows.length === 0 || count === null || cells.length >= count) return cells;
  }
}

/** Saves settled results: an idempotent upsert on (user_id, week_id). `seen_at` is never
 *  sent, so writing a week again (another tab or device settling it at the same time)
 *  can't make an already seen result show up again. Returns the rows as stored. */
export async function upsertBossResults(
  results: BossResultData[],
  resolvedAt: number
): Promise<BossResult[]> {
  if (results.length === 0) return [];
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("boss_results")
    .upsert(
      results.map((r) => ({
        user_id: userId,
        week_id: r.weekId,
        pct: r.pct,
        tier: r.tier,
        done_cells: r.doneCells,
        total_target: r.totalTarget,
        resolved_at: resolvedAt,
      })),
      { onConflict: "user_id,week_id" }
    )
    .select(RESULT_COLUMNS);
  if (error) throw error;
  return (data ?? []).map(rowToBossResult);
}

/** Marks as seen every unseen result up to `weekId` included: the one whose modal was
 *  just shown and the older ones, which won't be shown any more. */
export async function markBossResultsSeenUpTo(weekId: string, seenAt: number): Promise<void> {
  const userId = await getUserId();
  const { error } = await supabase
    .from("boss_results")
    .update({ seen_at: seenAt })
    .eq("user_id", userId)
    .is("seen_at", null)
    .lte("week_id", weekId);
  if (error) throw error;
}
