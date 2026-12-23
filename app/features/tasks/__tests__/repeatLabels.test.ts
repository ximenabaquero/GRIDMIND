import { describe, expect, it } from "vitest";
import { DAY_LETTERS, describeDays, EVERY_DAY, WEEKDAYS } from "@/app/features/tasks/repeatLabels";

describe("describeDays", () => {
  it("names the usual sets of days", () => {
    expect(describeDays(EVERY_DAY)).toBe("todos los días");
    expect(describeDays(WEEKDAYS)).toBe("lun a vie");
    expect(describeDays([5, 6])).toBe("sáb y dom");
  });

  it("says a single day in full", () => {
    expect(describeDays([0])).toBe("cada lunes");
    expect(describeDays([2])).toBe("cada miércoles");
    expect(describeDays([6])).toBe("cada domingo");
  });

  it("lists the days that are not in a row", () => {
    expect(describeDays([0, 2])).toBe("lun y mié");
    expect(describeDays([0, 2, 4])).toBe("lun, mié y vie");
    expect(describeDays([0, 1, 3])).toBe("lun, mar y jue");
  });

  it("joins three or more days in a row", () => {
    expect(describeDays([1, 2, 3])).toBe("mar a jue");
    expect(describeDays([0, 1, 2, 3, 4, 5])).toBe("lun a sáb");
    expect(describeDays([0, 1])).toBe("lun y mar");
  });

  it("has an answer for no days", () => {
    expect(describeDays([])).toBe("ningún día");
  });

  it("has one letter per day, Monday first", () => {
    expect(DAY_LETTERS).toEqual(["L", "M", "X", "J", "V", "S", "D"]);
  });
});
