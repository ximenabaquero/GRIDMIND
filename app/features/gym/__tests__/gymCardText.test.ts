import { describe, expect, it } from "vitest";
import {
  formatDayShort,
  formatGymUpdated,
  formatRecord,
  formatStreak,
  formatVolume,
  formatWeight,
  gymDayLabel,
  gymWeekDays,
} from "@/app/features/gym/gymCardText";

// The week of Monday 14 December 2026; "today" is Saturday 19.
const WEEK = "2026-12-14";
const TODAY = "2026-12-19";

describe("gymWeekDays", () => {
  const days = gymWeekDays(
    { weekKey: WEEK, completedDates: ["2026-12-14", "2026-12-16"], startedDates: ["2026-12-18"] },
    TODAY
  );

  it("gives the seven days, Monday first", () => {
    expect(days.map((d) => d.letter).join("")).toBe("LMXJVSD");
    expect(days[0].name).toBe("lunes");
    expect(days[6].name).toBe("domingo");
  });

  it("marks completed and started days", () => {
    expect(days.map((d) => d.state)).toEqual(["done", "none", "done", "none", "started", "none", "none"]);
  });

  it("knows today and the days still to come", () => {
    expect(days.map((d) => d.isToday)).toEqual([false, false, false, false, false, true, false]);
    expect(days.map((d) => d.isFuture)).toEqual([false, false, false, false, false, false, true]);
  });

  it("ignores a date outside the week", () => {
    const odd = gymWeekDays({ weekKey: WEEK, completedDates: ["2026-12-21", "2026-12-13"], startedDates: [] }, TODAY);
    expect(odd.every((d) => d.state === "none")).toBe(true);
  });

  it("in a past week no day is today or still to come", () => {
    const past = gymWeekDays({ weekKey: "2026-12-07", completedDates: [], startedDates: [] }, TODAY);
    expect(past.some((d) => d.isToday || d.isFuture)).toBe(false);
  });
});

describe("gymDayLabel", () => {
  const [mon, tue, , , fri, sat, sun] = gymWeekDays(
    { weekKey: WEEK, completedDates: ["2026-12-14"], startedDates: ["2026-12-18"] },
    TODAY
  );

  it("says what happened each day", () => {
    expect(gymDayLabel(mon)).toBe("lunes: entreno completado");
    expect(gymDayLabel(tue)).toBe("martes: sin entreno");
    expect(gymDayLabel(fri)).toBe("viernes: entreno empezado, sin terminar");
    expect(gymDayLabel(sat)).toBe("sábado (hoy): sin entreno");
    expect(gymDayLabel(sun)).toBe("domingo: aún no llega");
  });
});

describe("numbers", () => {
  it("writes a volume in whole kilos, with a dot every three digits", () => {
    expect(formatVolume(0)).toBe("0 kg");
    expect(formatVolume(980.4)).toBe("980 kg");
    expect(formatVolume(12450.5)).toBe("12.451 kg");
    expect(formatVolume(1234567)).toBe("1.234.567 kg");
    expect(formatVolume(-5)).toBe("0 kg");
  });

  it("writes a weight with one decimal at most, with a comma", () => {
    expect(formatWeight(60)).toBe("60 kg");
    expect(formatWeight(57.5)).toBe("57,5 kg");
    expect(formatWeight(57.46)).toBe("57,5 kg");
    expect(formatWeight(1000)).toBe("1.000 kg");
  });

  it("writes a record with the one it beat, when there was one", () => {
    expect(formatRecord({ name: "Press banca", weightKg: 60, previousKg: 57.5 })).toBe("Press banca 60 kg (antes 57,5 kg)");
    expect(formatRecord({ name: "Sentadilla", weightKg: 80, previousKg: null })).toBe("Sentadilla 80 kg");
    expect(formatRecord({ name: "Remo", weightKg: 40, previousKg: 0 })).toBe("Remo 40 kg");
  });

  it("counts the weeks of a streak", () => {
    expect(formatStreak(1)).toBe("1 semana");
    expect(formatStreak(5)).toBe("5 semanas");
  });
});

describe("dates", () => {
  it("writes a day short", () => {
    expect(formatDayShort("2026-12-17")).toBe("jue 17 dic");
    expect(formatDayShort("2027-01-03")).toBe("dom 3 ene");
  });

  // The tests run in one time zone; these dates are built in it, whichever it is.
  const now = new Date(2026, 11, 19, 11, 0);
  const at = (y: number, m0: number, d: number, h: number, min: number) => new Date(y, m0, d, h, min).toISOString();

  it("says when the gym tracker last wrote, as the clock here reads it", () => {
    expect(formatGymUpdated(at(2026, 11, 19, 10, 32), now)).toBe("hoy, 10:32");
    expect(formatGymUpdated(at(2026, 11, 19, 0, 5), now)).toBe("hoy, 0:05");
    expect(formatGymUpdated(at(2026, 11, 18, 18, 5), now)).toBe("ayer, 18:05");
    expect(formatGymUpdated(at(2026, 11, 12, 9, 0), now)).toBe("12 dic");
    expect(formatGymUpdated(at(2025, 11, 30, 9, 0), now)).toBe("30 dic 2025");
  });

  it("says nothing without a readable instant", () => {
    expect(formatGymUpdated(null, now)).toBeNull();
    expect(formatGymUpdated("no es una fecha", now)).toBeNull();
  });
});
