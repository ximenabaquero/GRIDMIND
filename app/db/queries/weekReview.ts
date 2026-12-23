import { supabase } from "@/app/lib/supabase";
import { getUserId } from "./_auth";

/** A day a track was done. */
export interface DoneDay {
  trackId: string;
  weekId: string;
  dayIndex: number; // 0=Mon … 6=Sun
}

/** Supabase's default "max rows" per request: a longer result comes in pages. */
const PAGE_SIZE = 1000;

/** The done days of `trackIds` from week `sinceWeekId` to week `untilWeekId`, both
 *  included: what the boss's weekly report needs, and nothing of what the tasks say.
 *  One request for all the tracks; more only past PAGE_SIZE rows (pages in id order, so
 *  they don't overlap). ISO week ids sort as strings, across years too. */
export async function getDoneDaysBetween(trackIds: string[], sinceWeekId: string, untilWeekId: string): Promise<DoneDay[]> {
  if (trackIds.length === 0) return [];
  const userId = await getUserId();
  const days: DoneDay[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("cells")
      .select("track_id,week_id,day_index")
      .eq("user_id", userId)
      .eq("status", "done")
      .in("track_id", trackIds)
      .gte("week_id", sinceWeekId)
      .lte("week_id", untilWeekId)
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = (data ?? []) as { track_id: string; week_id: string; day_index: number }[];
    for (const row of rows) days.push({ trackId: row.track_id, weekId: row.week_id, dayIndex: row.day_index });
    if (rows.length < PAGE_SIZE) return days;
  }
}
