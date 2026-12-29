import { gymDayIndex, shiftDateKey, type GymOverview, type GymRecord } from "@/app/lib/gymSummary";
import { getDayIndexUTC } from "@/app/lib/types";

// The words and the small drawings of the gym card. No network, no clock and no locale
// data in here: the same input always gives the same text, on any device.

const DAY_LETTERS = ["L", "M", "X", "J", "V", "S", "D"] as const;
const DAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] as const;
const DAY_SHORT = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"] as const;
const MONTH_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;

/** done: a completed session. started: some set done, no completed session. */
export type GymDayState = "done" | "started" | "none";

export interface GymDay {
  /** "L" … "D". */
  letter: string;
  /** "lunes" … "domingo". */
  name: string;
  state: GymDayState;
  isToday: boolean;
  /** After today: nothing could have happened yet. */
  isFuture: boolean;
}

/** The seven days of the week of `overview`, Monday first. */
export function gymWeekDays(overview: Pick<GymOverview, "weekKey" | "completedDates" | "startedDates">, todayKey: string): GymDay[] {
  const done = new Set(overview.completedDates.map((d) => gymDayIndex(d, overview.weekKey)));
  const started = new Set(overview.startedDates.map((d) => gymDayIndex(d, overview.weekKey)));
  return DAY_LETTERS.map((letter, i) => {
    const dateKey = shiftDateKey(overview.weekKey, i);
    return {
      letter,
      name: DAY_NAMES[i],
      state: done.has(i) ? "done" : started.has(i) ? "started" : "none",
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    };
  });
}

/** What a screen reader says for a day of the strip. */
export function gymDayLabel(day: GymDay): string {
  const what =
    day.state === "done" ? "entreno completado" : day.state === "started" ? "entreno empezado, sin terminar" : day.isFuture ? "aún no llega" : "sin entreno";
  return `${day.name}${day.isToday ? " (hoy)" : ""}: ${what}`;
}

/** A whole number with "." every three digits: 12450 → "12.450". */
function grouped(whole: number): string {
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** A weekly volume: whole kilos. 12450.4 → "12.450 kg". */
export function formatVolume(kg: number): string {
  return `${grouped(Math.max(0, Math.round(kg)))} kg`;
}

/** A weight on the bar: at most one decimal, with a comma. 57.5 → "57,5 kg". */
export function formatWeight(kg: number): string {
  const tenths = Math.round(Math.max(0, kg) * 10);
  const whole = Math.floor(tenths / 10);
  const decimal = tenths % 10;
  return `${grouped(whole)}${decimal ? `,${decimal}` : ""} kg`;
}

/** "Press banca 60 kg (antes 57,5 kg)". */
export function formatRecord(record: GymRecord): string {
  const before = record.previousKg !== null && record.previousKg > 0 ? ` (antes ${formatWeight(record.previousKg)})` : "";
  return `${record.name} ${formatWeight(record.weightKg)}${before}`;
}

/** "racha de 1 semana", "racha de 5 semanas". */
export function formatStreak(weeks: number): string {
  return weeks === 1 ? "1 semana" : `${weeks} semanas`;
}

function parts(dateKey: string): { year: number; month0: number; day: number } {
  const [year, month, day] = dateKey.split("-").map(Number);
  return { year, month0: month - 1, day };
}

/** A calendar day, short: "jue 17 dic". */
export function formatDayShort(dateKey: string): string {
  const { year, month0, day } = parts(dateKey);
  const weekday = (new Date(Date.UTC(year, month0, day)).getUTCDay() + 6) % 7;
  return `${DAY_SHORT[weekday]} ${day} ${MONTH_SHORT[month0]}`;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** When the gym tracker last wrote, as the user's clock reads it: "hoy, 10:32",
 *  "ayer, 18:05", "17 dic". Null when the instant cannot be read. */
export function formatGymUpdated(updatedAt: string | null, now: Date = new Date()): string | null {
  if (!updatedAt) return null;
  const at = new Date(updatedAt);
  if (Number.isNaN(at.getTime())) return null;
  const day = localDateKey(at);
  const today = localDateKey(now);
  const time = `${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
  if (day === today) return `hoy, ${time}`;
  if (day === shiftDateKey(today, -1)) return `ayer, ${time}`;
  const { month0, day: dayOfMonth, year } = parts(day);
  const short = `${dayOfMonth} ${MONTH_SHORT[month0]}`;
  return year === now.getFullYear() ? short : `${short} ${year}`;
}

/** What the toast says when workouts mark the days of a track: "«Gym» marcado por tu
 *  entreno de hoy.", "… del lunes 21.", "«Gym» marcado por 3 entrenos." */
export function markedText(trackName: string, dateKeys: readonly string[], todayKey: string): string {
  if (dateKeys.length !== 1) return `«${trackName}» marcado por ${dateKeys.length} entrenos.`;
  const [dateKey] = dateKeys;
  if (dateKey === todayKey) return `«${trackName}» marcado por tu entreno de hoy.`;
  const [year, month, day] = dateKey.split("-").map(Number);
  return `«${trackName}» marcado por tu entreno del ${DAY_NAMES[getDayIndexUTC(year, month - 1, day)]} ${day}.`;
}
