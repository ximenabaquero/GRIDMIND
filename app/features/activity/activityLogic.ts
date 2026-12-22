import type { Cell, Reflection, Track, TrackConfig } from "@/app/lib/types";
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

/** Whether finishing goes through the reflection step: only if the track has a
 *  reflection with something to fill in there. */
export function hasReflectStep(config: TrackConfig): boolean {
  if (config.reflectionLevel === "none") return false;
  const fields = config.reflectionFields;
  return !!fields.hasRating || !!fields.hasNotes || metricInReflection(config);
}

/** Why the activity can't be saved yet (shown to the user), or null. */
export function getCompletionBlocker(
  config: TrackConfig,
  progress: { itemCount: number; elapsedSeconds: number }
): string | null {
  if (config.kind === "task-based") {
    return config.taskMode?.mustHaveItems && progress.itemCount === 0
      ? "Agrega al menos una tarea para poder guardar."
      : null;
  }
  const min = config.sessionMode?.minDuration;
  if (min && progress.elapsedSeconds < min) {
    return `La sesión debe durar al menos ${formatDuration(min)} (llevas ${formatTime(progress.elapsedSeconds)}).`;
  }
  return null;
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
