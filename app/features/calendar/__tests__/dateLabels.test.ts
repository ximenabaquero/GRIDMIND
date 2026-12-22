import { describe, expect, it } from "vitest";
import { DAY_ABBR, DAY_NAMES, formatDayAndMonth, formatFullDate, formatMonth, parseDateKey } from "../dateLabels";

// vitest.config.ts pins TZ=America/Bogota (UTC-5): reading a dateKey through a
// local Date would give the day before.

describe("dateLabels", () => {
  it("lists the days from Monday, like Cell.dayIndex", () => {
    expect(DAY_NAMES).toHaveLength(7);
    expect(DAY_ABBR).toEqual(["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"]);
    DAY_NAMES.forEach((name, i) => expect(name.slice(0, 3).toUpperCase()).toBe(DAY_ABBR[i]));
  });

  it("parses a dateKey with a 0-indexed month", () => {
    expect(parseDateKey("2026-12-19")).toEqual([2026, 11, 19]);
  });

  it("formats a month as a title", () => {
    expect(formatMonth(2026, 11)).toBe("Diciembre de 2026");
    expect(formatMonth(2027, 0)).toBe("Enero de 2027");
  });

  it("formats a full date without shifting the day", () => {
    expect(formatFullDate("2026-12-19")).toBe("19 de diciembre de 2026");
    expect(formatFullDate("2027-01-01")).toBe("1 de enero de 2027");
  });

  it("names the weekday of a date", () => {
    expect(formatDayAndMonth("2026-12-14")).toBe("lunes 14 de diciembre");
    expect(formatDayAndMonth("2026-12-19")).toBe("sábado 19 de diciembre");
    expect(formatDayAndMonth("2026-12-20")).toBe("domingo 20 de diciembre");
    expect(formatDayAndMonth("2027-01-01")).toBe("viernes 1 de enero");
  });
});
