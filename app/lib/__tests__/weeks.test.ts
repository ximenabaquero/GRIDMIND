import { describe, expect, it } from "vitest";
import {
  getDayIndexUTC,
  getMondayOfWeek,
  getWeekDates,
  getWeekId,
  getWeekIdUTC,
  isWeekBefore,
  offsetWeek,
} from "@/app/lib/types";

// ISO 8601 facts used below:
// - 2026 has 53 ISO weeks: 2026-W53 runs Mon 2026-12-28 … Sun 2027-01-03.
// - 2027-W01 starts Mon 2027-01-04. 2026-W01 started Mon 2025-12-29.
// - 2025 and 2027 have 52 weeks; 2020 had 53 (2020-W53: 2020-12-28 … 2021-01-03).
// vitest.config.ts pins TZ=America/Bogota (UTC-5).

/** "YYYY-MM-DD" of a UTC-midnight Date (what getMondayOfWeek / getWeekDates return). */
const utcDay = (d: Date) => d.toISOString().slice(0, 10);

describe("getWeekId", () => {
  it.each([
    ["2026-12-21", 2026, 11, 21, "2026-W52"],
    ["2026-12-27 (Sun)", 2026, 11, 27, "2026-W52"],
    ["2026-12-28 (Mon)", 2026, 11, 28, "2026-W53"],
    ["2026-12-31 (Thu)", 2026, 11, 31, "2026-W53"],
    ["2027-01-01 (Fri)", 2027, 0, 1, "2026-W53"],
    ["2027-01-03 (Sun)", 2027, 0, 3, "2026-W53"],
    ["2027-01-04 (Mon)", 2027, 0, 4, "2027-W01"],
    ["2025-12-28 (Sun)", 2025, 11, 28, "2025-W52"],
    ["2025-12-29 (Mon)", 2025, 11, 29, "2026-W01"],
    ["2026-01-01 (Thu)", 2026, 0, 1, "2026-W01"],
    ["2021-01-03 (Sun)", 2021, 0, 3, "2020-W53"],
    ["2024-12-30 (Mon)", 2024, 11, 30, "2025-W01"],
    ["2027-03-01", 2027, 2, 1, "2027-W09"],
  ])("%s → %s", (_label, y, m0, d, expected) => {
    expect(getWeekId(new Date(y, m0, d))).toBe(expected);
  });

  it("zero-pads single-digit weeks", () => {
    expect(getWeekId(new Date(2027, 0, 11))).toBe("2027-W02");
  });

  it("uses the local calendar date, not the UTC one", () => {
    // 2027-01-03 22:00 in Bogotá = 2027-01-04 03:00 UTC (already 2027-W01 in UTC)
    expect(getWeekId(new Date("2027-01-04T03:00:00Z"))).toBe("2026-W53");
    // Last minute of Sunday local time is still the same week
    expect(getWeekId(new Date(2027, 0, 3, 23, 59, 59, 999))).toBe("2026-W53");
  });
});

describe("getWeekIdUTC / getDayIndexUTC", () => {
  it("matches getWeekId for the same calendar date", () => {
    expect(getWeekIdUTC(2026, 11, 31)).toBe("2026-W53");
    expect(getWeekIdUTC(2027, 0, 3)).toBe("2026-W53");
    expect(getWeekIdUTC(2027, 0, 4)).toBe("2027-W01");
    expect(getWeekIdUTC(2025, 11, 29)).toBe("2026-W01");
  });

  it("returns Mon=0 … Sun=6", () => {
    expect(getDayIndexUTC(2026, 11, 28)).toBe(0); // Mon
    expect(getDayIndexUTC(2026, 11, 31)).toBe(3); // Thu
    expect(getDayIndexUTC(2026, 11, 19)).toBe(5); // Sat
    expect(getDayIndexUTC(2027, 0, 3)).toBe(6); // Sun
  });

  it("agrees with getWeekId, getMondayOfWeek and getWeekDates on every day around the 2026/2027 boundary", () => {
    // 2026-12-01 … 2027-01-31
    for (let i = 0; i < 62; i++) {
      const local = new Date(2026, 11, 1 + i);
      const [y, m0, d] = [local.getFullYear(), local.getMonth(), local.getDate()];
      const weekId = getWeekIdUTC(y, m0, d);
      const dayIndex = getDayIndexUTC(y, m0, d);
      const label = `${y}-${m0 + 1}-${d}`;

      expect(getWeekId(local), label).toBe(weekId);
      expect(utcDay(getWeekDates(weekId)[dayIndex]), label).toBe(
        utcDay(new Date(Date.UTC(y, m0, d)))
      );
    }
  });
});

describe("getMondayOfWeek / getWeekDates", () => {
  it.each([
    ["2026-W53", "2026-12-28"],
    ["2027-W01", "2027-01-04"],
    ["2026-W01", "2025-12-29"],
    ["2026-W52", "2026-12-21"],
    ["2020-W53", "2020-12-28"],
  ])("Monday of %s is %s (UTC midnight)", (weekId, monday) => {
    const d = getMondayOfWeek(weekId);
    expect(d.toISOString()).toBe(`${monday}T00:00:00.000Z`);
    expect(d.getUTCDay()).toBe(1);
  });

  it("2026-W53 spans Mon 2026-12-28 … Sun 2027-01-03", () => {
    expect(getWeekDates("2026-W53").map(utcDay)).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });

  it("2027-W01 starts right after 2026-W53 ends", () => {
    const lastOfW53 = getWeekDates("2026-W53")[6].getTime();
    const firstOfW01 = getWeekDates("2027-W01")[0].getTime();
    expect(firstOfW01 - lastOfW53).toBe(86_400_000);
  });
});

describe("offsetWeek", () => {
  it.each([
    ["2026-W52", 1, "2026-W53"],
    ["2026-W53", 1, "2027-W01"],
    ["2026-W53", 2, "2027-W02"],
    ["2026-W51", 3, "2027-W01"],
    ["2026-W01", 52, "2026-W53"],
    ["2026-W01", 53, "2027-W01"],
    ["2020-W53", 1, "2021-W01"],
    ["2026-W10", 0, "2026-W10"],
  ])("forward: %s offset %d → %s", (weekId, n, expected) => {
    expect(offsetWeek(weekId, n)).toBe(expected);
  });

  it.each([
    ["2027-W01", -1, "2026-W53"],
    ["2026-W53", -1, "2026-W52"],
    ["2027-W02", -2, "2026-W53"],
    ["2027-W10", -10, "2026-W53"],
    ["2027-W01", -2, "2026-W52"],
    ["2027-W01", -53, "2026-W01"],
    ["2026-W01", -1, "2025-W52"],
    ["2027-W01", -105, "2025-W01"],
    ["2021-W01", -1, "2020-W53"],
  ])("backward: %s offset %d → %s", (weekId, n, expected) => {
    expect(offsetWeek(weekId, n)).toBe(expected);
  });

  it("never skips or repeats a week when walking back one at a time across 2026-W53", () => {
    const visited: string[] = [];
    let week = "2027-W03";
    for (let i = 0; i < 6; i++) {
      visited.push(week);
      week = offsetWeek(week, -1);
    }
    expect(visited).toEqual([
      "2027-W03",
      "2027-W02",
      "2027-W01",
      "2026-W53",
      "2026-W52",
      "2026-W51",
    ]);
  });

  it("round-trips: offsetWeek(offsetWeek(w, n), -n) === w", () => {
    for (const weekId of ["2026-W53", "2027-W01", "2026-W01", "2020-W53", "2025-W30"]) {
      for (const n of [1, 2, 5, 52, 53, 104, 260]) {
        expect(offsetWeek(offsetWeek(weekId, n), -n), `${weekId} ±${n}`).toBe(weekId);
      }
    }
  });
});

describe("isWeekBefore", () => {
  it.each([
    ["2026-W53", "2027-W01", true],
    ["2027-W01", "2026-W53", false],
    ["2026-W52", "2026-W53", true],
    ["2026-W53", "2026-W53", false],
    ["2025-W52", "2026-W01", true],
    ["2020-W53", "2021-W01", true],
    ["2026-W09", "2026-W10", true],
    ["2027-W01", "2026-W01", false],
  ])("isWeekBefore(%s, %s) → %s", (a, b, expected) => {
    expect(isWeekBefore(a, b)).toBe(expected);
  });

  it("is consistent with offsetWeek around the year boundary", () => {
    const week = "2026-W53";
    expect(isWeekBefore(offsetWeek(week, -1), week)).toBe(true);
    expect(isWeekBefore(week, offsetWeek(week, 1))).toBe(true);
    expect(isWeekBefore(offsetWeek(week, 1), week)).toBe(false);
  });
});
