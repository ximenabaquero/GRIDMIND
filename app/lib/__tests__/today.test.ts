import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTodayLocal, isFutureDay } from "@/app/lib/today";

// vitest.config.ts pins TZ=America/Bogota (UTC-5, no DST) for the whole suite.

describe("time zone pin", () => {
  it("runs the suite in America/Bogota (UTC-5)", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("America/Bogota");
    expect(new Date(2026, 11, 19, 20, 30).getTimezoneOffset()).toBe(300);
  });
});

describe("getTodayLocal (America/Bogota, UTC-5)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("Saturday 20:30 local stays Saturday although UTC is already Sunday", () => {
    // 2026-12-19 20:30 in Bogotá = 2026-12-20 01:30 UTC
    vi.setSystemTime(new Date("2026-12-20T01:30:00Z"));
    expect(new Date().getUTCDay()).toBe(0); // UTC getters would say Sunday

    expect(getTodayLocal()).toEqual({
      year: 2026,
      month0: 11,
      day: 19,
      dayIndex: 5, // Saturday
      dateKey: "2026-12-19",
      weekId: "2026-W51",
    });
  });

  it("Sunday 20:30 local stays in the current ISO week although UTC is already Monday of the next one", () => {
    // 2026-12-20 20:30 in Bogotá = 2026-12-21 01:30 UTC (Monday, 2026-W52)
    vi.setSystemTime(new Date("2026-12-21T01:30:00Z"));

    const today = getTodayLocal();
    expect(today.dateKey).toBe("2026-12-20");
    expect(today.dayIndex).toBe(6); // Sunday
    expect(today.weekId).toBe("2026-W51");
  });

  it("New Year's Eve 20:30 local is still 2026, in ISO week 2026-W53", () => {
    // 2026-12-31 20:30 in Bogotá = 2027-01-01 01:30 UTC
    vi.setSystemTime(new Date("2027-01-01T01:30:00Z"));

    expect(getTodayLocal()).toEqual({
      year: 2026,
      month0: 11,
      day: 31,
      dayIndex: 3, // Thursday
      dateKey: "2026-12-31",
      weekId: "2026-W53",
    });
  });

  it("Sunday 2027-01-03 is the last day of 2026-W53 and Monday 2027-01-04 starts 2027-W01", () => {
    vi.setSystemTime(new Date(2027, 0, 3, 23, 59, 59, 999));
    const sunday = getTodayLocal();
    expect(sunday.year).toBe(2027);
    expect(sunday.dateKey).toBe("2027-01-03");
    expect(sunday.dayIndex).toBe(6);
    expect(sunday.weekId).toBe("2026-W53");

    vi.setSystemTime(new Date(2027, 0, 4, 0, 0, 0, 0));
    const monday = getTodayLocal();
    expect(monday.dateKey).toBe("2027-01-04");
    expect(monday.dayIndex).toBe(0);
    expect(monday.weekId).toBe("2027-W01");
  });

  it("rolls over exactly at local midnight, not at UTC midnight", () => {
    // 19:00 local = 00:00 UTC of the next day: still the same local date
    vi.setSystemTime(new Date("2026-12-20T00:00:00Z"));
    expect(getTodayLocal().dateKey).toBe("2026-12-19");

    vi.setSystemTime(new Date(2026, 11, 19, 23, 59, 59, 999));
    expect(getTodayLocal().dateKey).toBe("2026-12-19");

    vi.setSystemTime(new Date(2026, 11, 20, 0, 0, 0, 0));
    expect(getTodayLocal().dateKey).toBe("2026-12-20");
  });

  it("zero-pads month and day in dateKey", () => {
    vi.setSystemTime(new Date(2027, 0, 4, 9, 0));
    expect(getTodayLocal().dateKey).toBe("2027-01-04");
  });

  it("maps every weekday to Mon=0 … Sun=6", () => {
    // 2026-12-14 is a Monday
    const indexes = Array.from({ length: 7 }, (_, i) => {
      vi.setSystemTime(new Date(2026, 11, 14 + i, 20, 30));
      return getTodayLocal().dayIndex;
    });
    expect(indexes).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("uses the `now` argument instead of the clock when given", () => {
    vi.setSystemTime(new Date(2030, 5, 1, 12, 0));
    const today = getTodayLocal(new Date(2026, 11, 19, 20, 30));
    expect(today.dateKey).toBe("2026-12-19");
    expect(today.weekId).toBe("2026-W51");
  });
});

describe("getTodayLocal in a UTC+ time zone (Asia/Tokyo, UTC+9)", () => {
  beforeEach(() => {
    vi.stubEnv("TZ", "Asia/Tokyo");
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs(); // back to America/Bogota
  });

  it("Monday 08:00 local is already Monday although UTC is still Sunday", () => {
    // 2026-12-21 08:00 in Tokyo = 2026-12-20 23:00 UTC (Sunday, 2026-W51)
    vi.setSystemTime(new Date("2026-12-20T23:00:00Z"));
    expect(new Date().getTimezoneOffset()).toBe(-540);

    const today = getTodayLocal();
    expect(today.dateKey).toBe("2026-12-21");
    expect(today.dayIndex).toBe(0);
    expect(today.weekId).toBe("2026-W52");
  });
});

describe("isFutureDay", () => {
  const today = { weekId: "2026-W53", dayIndex: 3 }; // Thursday 31 December

  it("only the days after today", () => {
    expect(isFutureDay({ weekId: "2026-W53", dayIndex: 4 }, today)).toBe(true);
    expect(isFutureDay({ weekId: "2026-W53", dayIndex: 3 }, today)).toBe(false);
    expect(isFutureDay({ weekId: "2026-W53", dayIndex: 2 }, today)).toBe(false);
  });

  it("across weeks and years, whatever the day of the week", () => {
    expect(isFutureDay({ weekId: "2027-W01", dayIndex: 0 }, today)).toBe(true);
    expect(isFutureDay({ weekId: "2026-W52", dayIndex: 6 }, today)).toBe(false);
  });
});
