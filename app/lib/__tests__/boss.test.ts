import { describe, expect, it } from "vitest";
import { BOSS_VICTORY_PCT, BOSS_WOUNDED_PCT, getBossTier } from "@/app/lib/bossTiers";
import { getBossForWeek } from "@/app/features/boss/bosses";

describe("getBossTier (≥100 victory · ≥70 wounded · <70 defeat)", () => {
  it("uses 100 and 70 as thresholds", () => {
    expect(BOSS_VICTORY_PCT).toBe(100);
    expect(BOSS_WOUNDED_PCT).toBe(70);
  });

  it.each([
    [0, "defeat"],
    [50, "defeat"],
    [69, "defeat"],
    [69.99, "defeat"],
    [70, "wounded"],
    [85, "wounded"],
    [99, "wounded"],
    [99.99, "wounded"],
    [100, "victory"],
    [101, "victory"],
    [150, "victory"],
  ] as const)("pct %s → %s", (pct, tier) => {
    expect(getBossTier(pct)).toBe(tier);
  });

  it("treats a negative or NaN percentage as a defeat", () => {
    expect(getBossTier(-10)).toBe("defeat");
    expect(getBossTier(Number.NaN)).toBe("defeat");
  });
});

describe("getBossForWeek", () => {
  it("returns a boss for every ISO week number, W53 included", () => {
    for (let week = 1; week <= 53; week++) {
      const weekId = `2026-W${String(week).padStart(2, "0")}`;
      const boss = getBossForWeek(weekId);
      expect(boss, weekId).toBeDefined();
      expect(boss.name, weekId).not.toBe("");
      expect(boss.emoji, weekId).not.toBe("");
    }
  });

  it("is deterministic and cycles every 10 weeks", () => {
    expect(getBossForWeek("2026-W53")).toEqual(getBossForWeek("2026-W53"));
    expect(getBossForWeek("2026-W13")).toEqual(getBossForWeek("2026-W03"));
    expect(getBossForWeek("2026-W53")).toEqual(getBossForWeek("2027-W03"));
    expect(getBossForWeek("2026-W53")).not.toEqual(getBossForWeek("2027-W01"));
  });
});
