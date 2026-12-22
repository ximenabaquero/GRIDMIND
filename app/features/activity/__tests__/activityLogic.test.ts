import { describe, expect, it } from "vitest";
import type { Cell, Track, TrackConfig } from "@/app/lib/types";
import {
  buildReflection,
  describeRecord,
  EMPTY_DRAFT,
  formatDuration,
  formatTime,
  getCompletionBlocker,
  hasReflectStep,
  metricInReflection,
  normalizeTrackConfig,
  PHASE_TRANSITION_MS,
  type LegacyTrackConfig,
} from "@/app/features/activity/activityLogic";

const taskConfig = (overrides: Partial<TrackConfig> = {}): TrackConfig => ({
  kind: "task-based",
  reflectionLevel: "optional",
  reflectionFields: {},
  taskMode: { mustHaveItems: false },
  ...overrides,
});

const sessionConfig = (overrides: Partial<TrackConfig> = {}): TrackConfig => ({
  kind: "session-based",
  reflectionLevel: "optional",
  reflectionFields: {},
  sessionMode: { hasTimer: true },
  ...overrides,
});

/** A guitar-like track: timer + BPM during the session, rating and notes after. */
const guitar = sessionConfig({
  reflectionFields: { hasRating: true, hasMetric: true, hasNotes: true, metricLabel: "BPM" },
});

describe("normalizeTrackConfig", () => {
  it("maps the legacy practice kind to a timed session track", () => {
    const config = normalizeTrackConfig({ kind: "practice", minDuration: 600, hasRating: true });
    expect(config.kind).toBe("session-based");
    expect(config.sessionMode).toEqual({ hasTimer: true, minDuration: 600 });
    expect(config.reflectionFields).toEqual({
      hasRating: true,
      hasMetric: false,
      hasNotes: false,
      metricLabel: undefined,
    });
    expect(config.reflectionLevel).toBe("optional");
  });

  it("maps the legacy habit and effort kinds to task tracks", () => {
    for (const kind of ["habit", "effort"] as const) {
      const config = normalizeTrackConfig({ kind, mustHaveItems: true });
      expect(config.kind).toBe("task-based");
      expect(config.taskMode).toEqual({ mustHaveItems: true });
    }
    expect(normalizeTrackConfig({ kind: "habit" }).taskMode).toEqual({ mustHaveItems: false });
  });

  it("keeps a current config as it is", () => {
    const current: LegacyTrackConfig = guitar;
    expect(normalizeTrackConfig(current)).toEqual(guitar);
  });
});

describe("hasReflectStep / metricInReflection", () => {
  it("has no reflection step when the track has no reflection", () => {
    expect(hasReflectStep(sessionConfig({ reflectionLevel: "none", reflectionFields: { hasNotes: true } }))).toBe(false);
  });

  it("has a reflection step for a rating or notes", () => {
    expect(hasReflectStep(guitar)).toBe(true);
    expect(hasReflectStep(taskConfig({ reflectionFields: { hasNotes: true } }))).toBe(true);
  });

  it("skips the empty reflection step of a session track that only measures a metric", () => {
    const bpmOnly = sessionConfig({ reflectionFields: { hasMetric: true } });
    expect(metricInReflection(bpmOnly)).toBe(false);
    expect(hasReflectStep(bpmOnly)).toBe(false);
  });

  it("asks a task track's metric in the reflection step", () => {
    const pages = taskConfig({ reflectionFields: { hasMetric: true } });
    expect(metricInReflection(pages)).toBe(true);
    expect(hasReflectStep(pages)).toBe(true);
  });
});

describe("getCompletionBlocker", () => {
  it("blocks a task track that requires items until it has one", () => {
    const config = taskConfig({ taskMode: { mustHaveItems: true } });
    expect(getCompletionBlocker(config, { itemCount: 0, elapsedSeconds: 0 })).toBe(
      "Agrega al menos una tarea para poder guardar."
    );
    expect(getCompletionBlocker(config, { itemCount: 1, elapsedSeconds: 0 })).toBeNull();
  });

  it("lets a task track without the requirement save an empty checklist", () => {
    expect(getCompletionBlocker(taskConfig(), { itemCount: 0, elapsedSeconds: 0 })).toBeNull();
  });

  it("blocks a session shorter than the minimum, saying how long it has been", () => {
    const config = sessionConfig({ sessionMode: { hasTimer: true, minDuration: 600 } });
    expect(getCompletionBlocker(config, { itemCount: 0, elapsedSeconds: 125 })).toBe(
      "La sesión debe durar al menos 10 min (llevas 02:05)."
    );
    expect(getCompletionBlocker(config, { itemCount: 0, elapsedSeconds: 600 })).toBeNull();
    expect(getCompletionBlocker(guitar, { itemCount: 0, elapsedSeconds: 3 })).toBeNull();
  });
});

describe("buildReflection", () => {
  it("saves nothing for a track without reflection", () => {
    const config = sessionConfig({ reflectionLevel: "none", reflectionFields: { hasNotes: true } });
    expect(buildReflection(config, undefined, { ...EMPTY_DRAFT, notes: "hola" })).toBeUndefined();
  });

  it("keeps the previous BPM, notes and feeling when left blank", () => {
    const previous = { rating: 5, feeling: "flow", notes: "Escalas", metric: 120 } as const;
    expect(buildReflection(guitar, previous, EMPTY_DRAFT)).toEqual(previous);
    expect(buildReflection(guitar, previous, { feeling: null, notes: "   ", metric: " " })).toEqual(previous);
  });

  it("replaces only the fields typed this time", () => {
    const previous = { rating: 5, feeling: "flow", notes: "Escalas", metric: 120 } as const;
    expect(buildReflection(guitar, previous, { feeling: "rough", notes: "", metric: "96" })).toEqual({
      rating: 1,
      feeling: "rough",
      notes: "Escalas",
      metric: 96,
    });
  });

  it("saves a metric of 0 instead of dropping it", () => {
    expect(buildReflection(guitar, { metric: 120 }, { ...EMPTY_DRAFT, metric: "0" })?.metric).toBe(0);
  });

  it("rates 3 by default and sets no undefined keys", () => {
    const reflection = buildReflection(guitar, undefined, EMPTY_DRAFT);
    expect(reflection).toEqual({ rating: 3 });
    expect(Object.keys(reflection ?? {})).toEqual(["rating"]);
  });

  it("returns undefined when nothing was set", () => {
    const notesOnly = taskConfig({ reflectionFields: { hasNotes: true } });
    expect(buildReflection(notesOnly, undefined, EMPTY_DRAFT)).toBeUndefined();
    expect(buildReflection(notesOnly, undefined, { ...EMPTY_DRAFT, notes: " Leí 20 páginas " })).toEqual({
      notes: "Leí 20 páginas",
    });
  });
});

describe("describeRecord", () => {
  const track = {
    config: { kind: "session-based", reflectionLevel: "optional", reflectionFields: { hasMetric: true, metricLabel: "BPM" } },
  } as Track;
  const cell = (fields: Partial<Cell>): Cell => ({
    id: "t_2026-W51_0", trackId: "t", weekId: "2026-W51", dayIndex: 0, status: "done", ...fields,
  });

  it("names the time, the metric and the notes", () => {
    expect(
      describeRecord(track, cell({ session: { duration: 1500, startedAt: 1 }, reflection: { metric: 92, notes: "bien" } }))
    ).toEqual(["25 min", "92 BPM", "notas"]);
  });

  it("is empty when there is nothing to lose", () => {
    expect(describeRecord(track, cell({}))).toEqual([]);
    // A session without a timer, and the default rating.
    expect(describeRecord(track, cell({ session: { duration: 0, startedAt: 1 }, reflection: { rating: 3, notes: " " } }))).toEqual([]);
    // The checklist isn't a record: unmarking keeps it.
    expect(describeRecord(track, cell({ items: [{ id: "a", text: "a", done: true }] }))).toEqual([]);
  });
});

describe("formatting", () => {
  it("formats the timer as mm:ss", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(65)).toBe("01:05");
    expect(formatTime(3600)).toBe("60:00");
  });

  it("formats short durations in seconds and longer ones in minutes", () => {
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(60)).toBe("1 min");
    expect(formatDuration(754)).toBe("12 min");
  });

  it("keeps the phase transition between 150 and 200 ms", () => {
    expect(PHASE_TRANSITION_MS).toBeGreaterThanOrEqual(150);
    expect(PHASE_TRANSITION_MS).toBeLessThanOrEqual(200);
  });
});
