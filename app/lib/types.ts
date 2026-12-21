// ─── Track types ────────────────────────────────────────────────────────────

export type CaptureMode = "task-based" | "session-based";
export type ReflectionLevel = "none" | "optional" | "required";

export interface ReflectionFields {
  hasRating?: boolean;
  hasMetric?: boolean;
  metricLabel?: string;  // e.g. "BPM", "pages", "reps", "km"
  hasNotes?: boolean;
}

export interface TaskModeConfig {
  mustHaveItems: boolean;  // Can't complete until ≥1 item?
}

export interface SessionModeConfig {
  hasTimer: boolean;
  minDuration?: number;    // seconds (optional minimum)
}

export interface TrackConfig {
  kind: "task-based" | "session-based";
  reflectionLevel: ReflectionLevel;  // "none", "optional", or "required"
  reflectionFields: ReflectionFields;
  taskMode?: TaskModeConfig;
  sessionMode?: SessionModeConfig;
}

export type TrackType = "practice" | "habit" | "effort";

export interface Track {
  id: string;
  name: string;
  type?: TrackType;     // optional: only seeded tracks carry one (see Dashboard practice filter)
  color: string;        // hex color
  icon: string;         // emoji
  weeklyTarget: number; // how many cells appear per week
  config: TrackConfig;
  createdAt: number;    // timestamp
  archivedAt?: number;
  order: number;        // display order in grid
}

// ─── Cell types ──────────────────────────────────────────────────────────────

export type CellStatus = "empty" | "in-progress" | "done" | "ghost";

export interface Item {
  id: string;
  text: string;
  done: boolean;
  completedAt?: number;
}

/** Back-compat alias: older code refers to checklist items as "Task". */
export type Task = Item;

export interface Session {
  duration: number;     // seconds
  startedAt: number;    // timestamp
}

export interface Reflection {
  rating?: 1 | 2 | 3 | 4 | 5;
  feeling?: "rough" | "solid" | "flow";
  notes?: string;
  metric?: number;      // BPM, pages, km, etc.
}

export interface Cell {
  id: string;              // `${trackId}_${weekId}_${dayIndex}`
  trackId: string;
  weekId: string;          // "2026-W11" (ISO week)
  dayIndex: number;        // 0=Mon … 6=Sun
  status: CellStatus;
  completedAt?: number;    // timestamp
  items?: Item[];          // for task-based tracks
  session?: Session;       // for session-based tracks
  reflection?: Reflection; // optional captured data from REFLECT phase
}

// ─── DayMood ─────────────────────────────────────────────────────────────────

export type MoodEmoji = "🔥" | "🙂" | "😐" | "😵‍💫" | "💀";

export interface DayMood {
  date: string;            // "2026-03-14"
  mood: MoodEmoji;
}

// ─── Boss Fight ───────────────────────────────────────────────────────────────

/** Outcome of the weekly boss fight. The thresholds live in app/lib/bossTiers.ts. */
export type BossTier = "victory" | "wounded" | "defeat";

export interface Boss {
  name: string;
  emoji: string;
  flavor: string;
}

/** Result of the boss fight of one week. The boss itself is not stored: it comes from
 *  the week (getBossForWeek). Computed by app/lib/bossResults.ts. */
export interface BossResultData {
  weekId: string;       // ISO week "YYYY-Www"
  pct: number;          // Math.round(100 × doneCells / totalTarget); can go past 100 (bonus cells)
  tier: BossTier;       // getBossTier(pct): ≥100 victory · ≥70 wounded · <70 defeat
  doneCells: number;
  totalTarget: number;
}

/** A settled result as stored in `public.boss_results` (one row per user and finished week). */
export interface BossResult extends BossResultData {
  resolvedAt: number;      // ms: when the week was settled
  seenAt: number | null;   // ms: when its result modal was shown; null = not yet (on any device)
}

// ─── Week helpers ─────────────────────────────────────────────────────────────

/** Returns "YYYY-Www" for a given Date */
export function getWeekId(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7; // Mon=1 … Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/** Returns Monday Date for a given weekId */
export function getMondayOfWeek(weekId: string): Date {
  const [yearStr, weekStr] = weekId.split("-W");
  const year = parseInt(yearStr);
  const week = parseInt(weekStr);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dayOfWeek = jan4.getUTCDay() || 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - (dayOfWeek - 1) + (week - 1) * 7);
  return monday;
}

/** Returns array of 7 dates (Mon–Sun) for a weekId */
export function getWeekDates(weekId: string): Date[] {
  const monday = getMondayOfWeek(weekId);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setUTCDate(monday.getUTCDate() + i);
    return d;
  });
}

export const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Returns true if weekId `a` is strictly before weekId `b` (cross-year-safe) */
export function isWeekBefore(a: string, b: string): boolean {
  return getMondayOfWeek(a).getTime() < getMondayOfWeek(b).getTime();
}

/** Offset weekId by n weeks */
export function offsetWeek(weekId: string, n: number): string {
  const monday = getMondayOfWeek(weekId);
  monday.setUTCDate(monday.getUTCDate() + n * 7);
  // getMondayOfWeek returns a UTC-midnight date, so read it with UTC methods
  // (getDate() would give the wrong day in UTC-N timezones)
  const d = new Date(Date.UTC(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}
/** Returns ISO week ID for a UTC calendar date (year, month 0-indexed, day).
 *  Safe to use with UTC midnight Date objects — does not read local components. */
export function getWeekIdUTC(year: number, month0: number, day: number): string {
  const d = new Date(Date.UTC(year, month0, day));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/** Returns day index (0=Mon … 6=Sun) for a UTC calendar date */
export function getDayIndexUTC(year: number, month0: number, day: number): number {
  const utcDay = new Date(Date.UTC(year, month0, day)).getUTCDay();
  return utcDay === 0 ? 6 : utcDay - 1;
}