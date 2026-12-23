import { getMondayOfWeek } from "./types";

// What GridMind shows about the gym comes from `public.gym_week_summaries`, a table of
// the gym tracker (its SQL lives in that repo: supabase/migrations/
// 20261222000100_gym_week_summaries.sql). The gym tracker WRITES one row per user and
// training week; GridMind only READS them, and never keeps a copy: an old row can still
// change (fixing a past week moves the streak and the records of the following ones).
//
// This file is the reading side of that contract: how a row is parsed and how the rows
// of the last weeks become what the card shows. No network and no clock in here.

/** How many weeks back the card reads, the current one included. */
export const GYM_SUMMARY_WEEKS = 8;

/** A personal record beaten in a week. */
export interface GymRecord {
  name: string;               // the exercise's name in that session
  weightKg: number;
  previousKg: number | null;  // the record it beat; null if there was none
}

/** One row of `gym_week_summaries`. Dates are LOCAL calendar dates, "YYYY-MM-DD". */
export interface GymWeekSummary {
  weekKey: string;                // Monday of the week
  goalDays: number;               // the goal that week had (1–7)
  completedDates: string[];       // days with a completed session, sorted
  startedDates: string[];         // days with some set done and no completed session
  volumeKg: number;
  volumeEstimated: boolean;       // some set counted its planned reps («≈»)
  streakWeeks: number;            // streak counted UP TO that week
  records: GymRecord[];           // heaviest first
  lastCompletedAt: string | null; // ISO instant; null when a past day was filled in later
  updatedAt: string | null;       // ISO instant of the gym tracker's last write
}

/** What the card shows for the current week. */
export interface GymOverview {
  weekKey: string;
  /** This week's goal; with no row for this week yet, the latest known one. */
  goalDays: number;
  completedDates: string[];
  startedDates: string[];
  goalMet: boolean;
  /** Weeks in a row meeting the goal, as of today. */
  streakWeeks: number;
  volumeKg: number;
  volumeEstimated: boolean;
  /** Last week's volume; null when that week has no row. */
  previousVolumeKg: number | null;
  /** Records beaten this week, heaviest first. */
  records: GymRecord[];
  /** Day of the latest completed session among the weeks read; null if none. */
  lastWorkoutDate: string | null;
  /** Latest write of the gym tracker among the weeks read: how fresh all of this is. */
  updatedAt: string | null;
}

// ─── Parsing ────────────────────────────────────────────────────────────────

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function isDateKey(value: unknown): value is string {
  return typeof value === "string" && DATE_KEY.test(value);
}

/** A finite number from a JSON number or a numeric string (Postgres `numeric` may
 *  arrive either way), else null. */
function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toDateKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(isDateKey))].sort();
}

function toInstant(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

function toRecords(value: unknown): GymRecord[] {
  if (!Array.isArray(value)) return [];
  const records: GymRecord[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) continue;
    const { name, weightKg, previousKg } = entry as Record<string, unknown>;
    const weight = toNumber(weightKg);
    if (typeof name !== "string" || name.trim() === "" || weight === null || weight <= 0) continue;
    records.push({ name: name.trim(), weightKg: weight, previousKg: toNumber(previousKg) });
  }
  return records;
}

/** A row of `gym_week_summaries` as the card uses it, or null when it cannot be read
 *  (no valid week or goal). Everything else falls back to "nothing that week": the
 *  table belongs to another app, so a surprise in it must not break this one. */
export function parseGymWeekSummary(row: Record<string, unknown>): GymWeekSummary | null {
  const goalDays = toNumber(row.goal_days);
  if (!isDateKey(row.week_key) || goalDays === null || goalDays < 1) return null;
  const completedDates = toDateKeys(row.completed_dates);
  return {
    weekKey: row.week_key,
    goalDays: Math.min(7, Math.floor(goalDays)),
    completedDates,
    // A day is never in both lists; if it ever were, completed wins.
    startedDates: toDateKeys(row.started_dates).filter((d) => !completedDates.includes(d)),
    volumeKg: Math.max(0, toNumber(row.volume_kg) ?? 0),
    volumeEstimated: row.volume_estimated === true,
    streakWeeks: Math.max(0, Math.floor(toNumber(row.streak_weeks) ?? 0)),
    records: toRecords(row.records),
    lastCompletedAt: toInstant(row.last_completed_at),
    updatedAt: toInstant(row.updated_at),
  };
}

// ─── Weeks and days ─────────────────────────────────────────────────────────

/** The `week_key` of an ISO week id ("2026-W51" → "2026-12-14"): its Monday. Both apps
 *  cut the week on the local calendar's Monday, so they name the same seven days. */
export function gymWeekKey(weekId: string): string {
  return getMondayOfWeek(weekId).toISOString().slice(0, 10);
}

/** A date key moved by whole days (calendar math in UTC: no daylight-saving surprises). */
export function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Position of a day inside a week: 0 = Monday … 6 = Sunday; -1 when it is outside. */
export function gymDayIndex(dateKey: string, weekKey: string): number {
  const [y1, m1, d1] = dateKey.split("-").map(Number);
  const [y2, m2, d2] = weekKey.split("-").map(Number);
  const diff = Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86_400_000);
  return diff >= 0 && diff <= 6 ? diff : -1;
}

// ─── The card ───────────────────────────────────────────────────────────────

function metGoal(week: GymWeekSummary): boolean {
  return week.completedDates.length >= week.goalDays;
}

function latestInstant(weeks: GymWeekSummary[]): string | null {
  let latest: string | null = null;
  for (const { updatedAt } of weeks) {
    if (updatedAt && (latest === null || Date.parse(updatedAt) > Date.parse(latest))) latest = updatedAt;
  }
  return latest;
}

/** What the card shows for `currentWeekKey`, from the rows of the last weeks (any order).
 *  Null when nothing has arrived yet: the gym tracker has not synced to this account.
 *
 *  The rules, agreed with the gym tracker:
 *   - A missing week is a week with zero days.
 *   - A row's streak is counted up to its week, and a week in progress does not break
 *     it. So with a row for this week, that is today's streak. Without one, it is last
 *     week's, but only if last week met its goal; otherwise the streak is over.
 *   - `lastCompletedAt` can be null with completed days, so the last workout is read
 *     from the days themselves. */
export function buildGymOverview(rows: GymWeekSummary[], currentWeekKey: string): GymOverview | null {
  // Newest first; a row dated after this week (a phone with the wrong date) is ignored.
  const weeks = rows
    .filter((w) => w.weekKey <= currentWeekKey)
    .sort((a, b) => (a.weekKey < b.weekKey ? 1 : a.weekKey > b.weekKey ? -1 : 0));
  if (weeks.length === 0) return null;

  const current = weeks.find((w) => w.weekKey === currentWeekKey);
  const previous = weeks.find((w) => w.weekKey === shiftDateKey(currentWeekKey, -7));
  const lastTrained = weeks.find((w) => w.completedDates.length > 0);

  let streakWeeks = 0;
  if (current) streakWeeks = current.streakWeeks;
  else if (previous && metGoal(previous)) streakWeeks = previous.streakWeeks;

  return {
    weekKey: currentWeekKey,
    goalDays: (current ?? weeks[0]).goalDays,
    completedDates: current?.completedDates ?? [],
    startedDates: current?.startedDates ?? [],
    goalMet: current ? metGoal(current) : false,
    streakWeeks,
    volumeKg: current?.volumeKg ?? 0,
    volumeEstimated: current?.volumeEstimated ?? false,
    previousVolumeKg: previous ? previous.volumeKg : null,
    records: current?.records ?? [],
    lastWorkoutDate: lastTrained ? lastTrained.completedDates[lastTrained.completedDates.length - 1] : null,
    updatedAt: latestInstant(weeks),
  };
}
