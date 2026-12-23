import { supabase } from "@/app/lib/supabase";
import { getUserId } from "./_auth";
import { parseGymWeekSummary, type GymWeekSummary } from "@/app/lib/gymSummary";

// Table `public.gym_week_summaries`: it belongs to the gym tracker, which shares this
// Supabase project and writes one row per user and training week. GridMind only reads
// it, with the same session and the same row-level security (user_id = auth.uid()).

const SUMMARY_COLUMNS =
  "week_key, goal_days, completed_dates, started_dates, volume_kg, volume_estimated, streak_weeks, records, last_completed_at, updated_at";

/** Whether a Supabase error says the table is not there: the gym tracker's SQL has not
 *  been run in this project. PGRST205 is the API's "not in the schema cache"; 42P01 is
 *  Postgres's own "undefined table". */
export function isMissingTableError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === "PGRST205" || code === "42P01";
}

/** The gym tracker's weekly summaries from the week of `sinceWeekKey` (a Monday,
 *  "YYYY-MM-DD") on, oldest first. Rows that cannot be read are left out.
 *
 *  Returns null when the table does not exist yet: the gym is simply not connected,
 *  which is not an error for GridMind. Any other failure is thrown. */
export async function getGymWeekSummaries(sinceWeekKey: string): Promise<GymWeekSummary[] | null> {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from("gym_week_summaries")
    .select(SUMMARY_COLUMNS)
    .eq("user_id", userId)
    .gte("week_key", sinceWeekKey)
    .order("week_key", { ascending: true });
  if (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
  const summaries: GymWeekSummary[] = [];
  for (const row of data ?? []) {
    const summary = parseGymWeekSummary(row as Record<string, unknown>);
    if (summary) summaries.push(summary);
  }
  return summaries;
}
