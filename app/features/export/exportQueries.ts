import { supabase } from "@/app/lib/supabase";
import { getUserId } from "@/app/db/queries/_auth";
import type { DbRow, ExportRows } from "./exportData";

// The reads of an export: every row of the signed-in user, not just the weeks on screen.
// They live here, next to their only caller, and follow app/db/queries: the user's id
// narrows each query and RLS is what really limits it to their own rows.

/** Rows asked for per request. Supabase caps every answer at its "Max rows" setting (1000
 *  by default), so a longer table is read in pages instead of being silently cut. */
export const EXPORT_PAGE_SIZE = 1000;

type ExportTable = "tracks" | "cells" | "boss_results";

/** Every row of `table` that belongs to the user. `orderBy` is a column that never
 *  changes and doesn't repeat within a user's rows, so the pages don't overlap. The loop
 *  goes by the exact count, not by the size of a page: a project with a lower "Max rows"
 *  than EXPORT_PAGE_SIZE gets shorter pages, and is still read to the end. */
async function getAllRows(table: ExportTable, orderBy: string, userId: string): Promise<DbRow[]> {
  const rows: DbRow[] = [];
  for (;;) {
    const { data, error, count } = await supabase
      .from(table)
      .select("*", { count: "exact" })
      .eq("user_id", userId)
      .order(orderBy, { ascending: true })
      .range(rows.length, rows.length + EXPORT_PAGE_SIZE - 1);
    if (error) throw error;
    const page: DbRow[] = data ?? [];
    rows.push(...page);
    if (page.length === 0 || (typeof count === "number" && rows.length >= count)) return rows;
  }
}

/** Everything the user has stored: the tracks (ARCHIVED ONES INCLUDED), every cell and,
 *  for the backup, the boss results. It throws if any read fails: there is no such thing
 *  as half an export. */
export async function getExportRows({ withBossResults }: { withBossResults: boolean }): Promise<ExportRows> {
  const userId = await getUserId();
  const [tracks, cells, bossResults] = await Promise.all([
    getAllRows("tracks", "id", userId),
    getAllRows("cells", "id", userId),
    withBossResults ? getAllRows("boss_results", "week_id", userId) : [],
  ]);
  return { tracks, cells, bossResults };
}
