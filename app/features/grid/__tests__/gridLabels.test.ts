import { describe, expect, it } from "vitest";
import { getWeekDates } from "@/app/lib/types";
import type { Cell, Track } from "@/app/lib/types";
import { cellAriaLabel, DAY_ABBREVIATIONS, formatMetric, formatWeekRange } from "@/app/features/grid/gridLabels";

// vitest.config.ts pins TZ=America/Bogota (UTC-5): reading a week's UTC midnights with
// local getters would give the day before, so every expected date below would be off by one.

const guitar: Track = {
  id: "t1",
  name: "Guitarra",
  color: "#8B5CF6",
  icon: "🎸",
  weeklyTarget: 7,
  config: {
    kind: "session-based",
    reflectionLevel: "optional",
    reflectionFields: { hasMetric: true, metricLabel: "BPM" },
  },
  createdAt: 0,
  order: 0,
};
const withUnit = (metricLabel?: string): Track => ({
  ...guitar,
  config: { ...guitar.config, reflectionFields: { hasMetric: true, metricLabel } },
});
const cellWith = (reflection?: Cell["reflection"]): Cell => ({
  id: "t1_2026-W51_0",
  trackId: "t1",
  weekId: "2026-W51",
  dayIndex: 0,
  status: "done",
  reflection,
});

describe("formatWeekRange", () => {
  it.each([
    ["within a month", "2026-W51", "14–20 dic 2026"],
    ["from the 1st", "2026-W23", "1–7 jun 2026"],
    ["across two months", "2026-W49", "30 nov – 6 dic 2026"],
    ["across New Year", "2026-W53", "28 dic – 3 ene 2027"],
    ["across New Year, in the first week of the year", "2026-W01", "29 dic – 4 ene 2026"],
  ])("%s: %s → %s", (_case, weekId, expected) => {
    expect(formatWeekRange(weekId)).toBe(expected);
  });

  it("has a Spanish abbreviation for every month", () => {
    // The 15th of each month, by the ISO week it falls in.
    const weeks = ["03", "07", "11", "16", "20", "25", "29", "33", "38", "42", "46", "51"];
    expect(weeks.map((w) => formatWeekRange(`2026-W${w}`).match(/[a-z]+/)?.[0])).toEqual([
      "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic",
    ]);
  });
});

describe("DAY_ABBREVIATIONS", () => {
  it("goes from Monday to Sunday, in capitals as shown", () => {
    expect(DAY_ABBREVIATIONS.map((d) => d.toUpperCase())).toEqual(["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"]);
  });
});

describe("formatMetric", () => {
  it("adds the track's unit", () => {
    expect(formatMetric(guitar, cellWith({ metric: 92 }))).toBe("92 BPM");
    expect(formatMetric(withUnit(" km "), cellWith({ metric: 7.5 }))).toBe("7.5 km");
  });

  it("shows the number alone when the track has no unit", () => {
    expect(formatMetric(withUnit(undefined), cellWith({ metric: 92 }))).toBe("92");
    expect(formatMetric(withUnit("  "), cellWith({ metric: 92 }))).toBe("92");
  });

  it("copes with legacy configs without reflectionFields", () => {
    const legacy = { ...guitar, config: { kind: "practice" } } as unknown as Track;
    expect(formatMetric(legacy, cellWith({ metric: 92 }))).toBe("92");
  });

  it("is null without a metric", () => {
    expect(formatMetric(guitar, cellWith())).toBeNull();
    expect(formatMetric(guitar, cellWith({ rating: 4 }))).toBeNull();
  });
});

describe("cellAriaLabel", () => {
  const dates = getWeekDates("2026-W51"); // Mon 2026-12-14 … Sun 2026-12-20
  const label = (overrides: Partial<Parameters<typeof cellAriaLabel>[0]> = {}) =>
    cellAriaLabel({ trackName: "Guitarra", date: dates[0], status: "empty", ...overrides });

  it("says track, day, status and metric", () => {
    expect(label({ status: "done", metric: "92 BPM" })).toBe("Guitarra, lunes 14, completado, 92 BPM");
  });

  it.each([
    ["done", "completado"],
    ["in-progress", "en progreso"],
    ["empty", "pendiente"],
    ["ghost", "no completado"],
  ] as const)("status %s → %s", (status, text) => {
    expect(label({ status })).toBe(`Guitarra, lunes 14, ${text}`);
    expect(label({ status, metric: null })).toBe(`Guitarra, lunes 14, ${text}`);
  });

  it("names every day of the week with its own date", () => {
    expect(dates.map((date) => label({ date }))).toEqual([
      "Guitarra, lunes 14, pendiente",
      "Guitarra, martes 15, pendiente",
      "Guitarra, miércoles 16, pendiente",
      "Guitarra, jueves 17, pendiente",
      "Guitarra, viernes 18, pendiente",
      "Guitarra, sábado 19, pendiente",
      "Guitarra, domingo 20, pendiente",
    ]);
  });

  it("follows the dates across New Year", () => {
    const newYear = getWeekDates("2026-W53");
    expect(label({ date: newYear[3] })).toBe("Guitarra, jueves 31, pendiente");
    expect(label({ date: newYear[4] })).toBe("Guitarra, viernes 1, pendiente");
    expect(label({ date: newYear[6] })).toBe("Guitarra, domingo 3, pendiente");
  });

  it("tells a running session from a paused one", () => {
    expect(label({ sessionState: "running" })).toBe("Guitarra, lunes 14, pendiente, sesión en curso");
    expect(label({ sessionState: "paused" })).toBe("Guitarra, lunes 14, pendiente, sesión en pausa");
    expect(label({ sessionState: null })).toBe("Guitarra, lunes 14, pendiente");
  });

  it("says the metric before the session on a done day with a new session", () => {
    expect(label({ status: "done", metric: "92 BPM", sessionState: "running" })).toBe(
      "Guitarra, lunes 14, completado, 92 BPM, sesión en curso"
    );
  });

  it("uses the track's name as the user wrote it", () => {
    expect(label({ trackName: "Leer 📖 (inglés)" })).toBe("Leer 📖 (inglés), lunes 14, pendiente");
  });
});
