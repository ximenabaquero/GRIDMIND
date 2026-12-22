import type { Cell, Reflection, Track, TrackConfig } from "@/app/lib/types";
import { countPendingItems } from "@/app/lib/cellStatus";
import { formatMetric } from "@/app/features/grid/gridLabels";
import type { useSessionTimer } from "./useSessionTimer";

// Pure helpers of the activity modal: no React, no stores (see __tests__).

/** Length of the fade between phases of the activity modal (PhaseTransition). */
export const PHASE_TRANSITION_MS = 180;

/** The cell's session timer, as useSessionTimer returns it. */
export type SessionTimer = ReturnType<typeof useSessionTimer>;

/** Track configs persisted before the current TrackConfig shape: legacy `kind`
 *  values ("practice" | "habit" | "effort") and flat fields instead of the nested
 *  taskMode / sessionMode / reflectionFields. Every field is optional. */
export interface LegacyTrackConfig extends Partial<Omit<TrackConfig, "kind">> {
  kind?: TrackConfig["kind"] | "practice" | "habit" | "effort";
  mustHaveItems?: boolean;
  hasTimer?: boolean;
  minDuration?: number;
  hasRating?: boolean;
  hasMetric?: boolean;
  hasNotes?: boolean;
  metricLabel?: string;
}

/** Normalizes legacy/flat config shapes into the current TrackConfig. */
export function normalizeTrackConfig(rawConfig: LegacyTrackConfig): TrackConfig {
  const isLegacyTask = rawConfig.kind === "habit" || rawConfig.kind === "effort";
  return {
    ...rawConfig,
    kind:
      rawConfig.kind === "practice"
        ? "session-based"
        : isLegacyTask
          ? "task-based"
          : rawConfig.kind,
    reflectionLevel: rawConfig.reflectionLevel ?? "optional",
    taskMode: isLegacyTask ? { mustHaveItems: rawConfig.mustHaveItems ?? false } : rawConfig.taskMode,
    sessionMode:
      rawConfig.kind === "practice"
        ? { hasTimer: rawConfig.hasTimer ?? true, minDuration: rawConfig.minDuration }
        : rawConfig.sessionMode,
    reflectionFields: rawConfig.reflectionFields ?? {
      hasRating: rawConfig.hasRating ?? false,
      hasMetric: rawConfig.hasMetric ?? false,
      hasNotes: rawConfig.hasNotes ?? false,
      metricLabel: rawConfig.metricLabel,
    },
  } as TrackConfig;
}

export type Feeling = NonNullable<Reflection["feeling"]>;

export const FEELINGS: { key: Feeling; label: string; rating: 1 | 3 | 5 }[] = [
  { key: "rough", label: "Difícil", rating: 1 },
  { key: "solid", label: "Bien", rating: 3 },
  { key: "flow", label: "En flow", rating: 5 },
];

/** What the user typed for the reflection, before it's saved. */
export interface ReflectionDraft {
  feeling: Feeling | null;
  notes: string;
  /** As typed in the number input ("" when left blank). */
  metric: string;
}

export const EMPTY_DRAFT: ReflectionDraft = { feeling: null, notes: "", metric: "" };

/** "05:12": minutes and seconds of a timer. */
export function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

/** "45 s" under a minute, "12 min" from there. */
export function formatDuration(s: number): string {
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min`;
}

/** What a cell has saved besides its checklist, to name it before erasing it:
 *  ["25 min", "92 BPM", "notas"]. Empty when there is nothing to lose. */
export function describeRecord(track: Track, cell: Cell): string[] {
  const duration = cell.session?.duration ?? 0;
  return [
    duration > 0 && formatDuration(duration),
    formatMetric(track, cell),
    !!cell.reflection?.notes?.trim() && "notas",
  ].filter((part): part is string => !!part);
}

/** Session tracks take the metric (e.g. BPM) during the session; task tracks
 *  take it with the reflection. */
export function metricInReflection(config: TrackConfig): boolean {
  return config.kind === "task-based" && !!config.reflectionFields.hasMetric;
}

/** Whether the track has a reflection with something to fill in: a step to finish a
 *  session, an optional section in a task day. */
export function hasReflectStep(config: TrackConfig): boolean {
  if (config.reflectionLevel === "none") return false;
  const fields = config.reflectionFields;
  return !!fields.hasRating || !!fields.hasNotes || metricInReflection(config);
}

/** Why the session can't be saved yet (shown to the user), or null. */
export function getCompletionBlocker(config: TrackConfig, elapsedSeconds: number): string | null {
  const min = config.sessionMode?.minDuration;
  if (min && elapsedSeconds < min) {
    return `La sesión debe durar al menos ${formatDuration(min)} (llevas ${formatTime(elapsedSeconds)}).`;
  }
  return null;
}

/** What the modal says about a day of a task track that isn't done, and whether it offers
 *  to mark it. With tasks the status is only theirs (app/lib/cellStatus.ts), so there is
 *  nothing to offer: unchecked tasks are never completed by completing the day. */
export function describeTaskDay(
  config: TrackConfig,
  cell: Pick<Cell, "status" | "items">,
  isFuture: boolean
): { canMark: boolean; hint: string | null } {
  if (cell.status === "done") return { canMark: false, hint: null };
  if (cell.items?.length) {
    const pending = countPendingItems(cell.items);
    return { canMark: false, hint: pending > 0 ? "El día quedará hecho cuando marques todas las tareas." : null };
  }
  if (isFuture) {
    return {
      canMark: false,
      hint: "Este día aún no llega: puedes planear tareas, pero no marcarlo como hecho.",
    };
  }
  if (config.taskMode?.mustHaveItems) {
    return { canMark: false, hint: "Este track necesita al menos una tarea para completar el día." };
  }
  return { canMark: true, hint: "Agrega tareas y márcalas al terminarlas, o marca el día como hecho sin tareas." };
}

/** The reflection to save, or undefined when the track has none (or nothing
 *  was set). The saved reflection replaces the stored one, so a field left
 *  blank this time (BPM, notes, feeling) keeps the value of the previous
 *  session instead of being wiped. Only defined values are set: an
 *  `undefined` key would still count as "has a reflection". */
export function buildReflection(
  config: TrackConfig,
  previous: Reflection | undefined,
  draft: ReflectionDraft
): Reflection | undefined {
  if (config.reflectionLevel === "none") return undefined;
  const fields = config.reflectionFields;
  const reflection: Reflection = {};

  if (fields.hasRating) {
    const chosen = draft.feeling ? FEELINGS.find((f) => f.key === draft.feeling) : undefined;
    if (chosen) {
      reflection.rating = chosen.rating;
      reflection.feeling = chosen.key;
    } else {
      reflection.rating = previous?.rating ?? 3;
      if (previous?.feeling) reflection.feeling = previous.feeling;
    }
  }

  if (fields.hasNotes) {
    const notes = draft.notes.trim() || previous?.notes;
    if (notes) reflection.notes = notes;
  }

  if (fields.hasMetric) {
    const parsed = draft.metric.trim() === "" ? NaN : Number(draft.metric);
    const metric = Number.isFinite(parsed) ? parsed : previous?.metric;
    if (metric !== undefined) reflection.metric = metric;
  }

  return Object.keys(reflection).length > 0 ? reflection : undefined;
}

// ─── The optional note of a task day ─────────────────────────────────────────
// Unlike a session's reflection, it is edited in place: the form shows what is stored,
// and a field left blank erases it.

/** What the form shows for a stored reflection. */
export function draftFromReflection(reflection: Reflection | undefined): ReflectionDraft {
  return {
    feeling: reflection?.feeling ?? null,
    notes: reflection?.notes ?? "",
    metric: reflection?.metric === undefined ? "" : String(reflection.metric),
  };
}

/** The reflection to store after editing it, or null when nothing is left. Only the fields
 *  in the form change, and no rating is made up when none was chosen. */
export function editReflection(
  config: TrackConfig,
  previous: Reflection | undefined,
  draft: ReflectionDraft
): Reflection | null {
  const fields = config.reflectionFields;
  const reflection: Reflection = { ...previous };

  if (fields.hasRating) {
    const chosen = FEELINGS.find((f) => f.key === draft.feeling);
    if (chosen) {
      reflection.rating = chosen.rating;
      reflection.feeling = chosen.key;
    } else if (previous?.feeling) {
      // It was taken off. (A rating stored without a feeling isn't in the form: it stays.)
      delete reflection.rating;
      delete reflection.feeling;
    }
  }

  if (fields.hasNotes) {
    const notes = draft.notes.trim();
    if (notes) reflection.notes = notes;
    else delete reflection.notes;
  }

  if (fields.hasMetric) {
    const metric = draft.metric.trim() === "" ? NaN : Number(draft.metric);
    if (Number.isFinite(metric)) reflection.metric = metric;
    else delete reflection.metric;
  }

  return Object.keys(reflection).length > 0 ? reflection : null;
}

export function isSameReflection(a: Reflection | null | undefined, b: Reflection | null | undefined): boolean {
  return (["rating", "feeling", "notes", "metric"] as const).every((key) => a?.[key] === b?.[key]);
}

/** What the section of the note is called: "nota / calificación / páginas". */
export function reflectionLabel(config: TrackConfig): string {
  const fields = config.reflectionFields;
  return [
    fields.hasNotes && "nota",
    fields.hasRating && "calificación",
    metricInReflection(config) && (fields.metricLabel?.trim() || "métrica"),
  ]
    .filter(Boolean)
    .join(" / ");
}

/** What is stored in it, in one line: "Bien · 20 páginas · Leí en el bus". "" if nothing
 *  the form shows. */
export function describeReflection(track: Track, cell: Cell): string {
  return [
    FEELINGS.find((f) => f.key === cell.reflection?.feeling)?.label,
    formatMetric(track, cell),
    cell.reflection?.notes?.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
}
