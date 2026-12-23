import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Item } from "@/app/lib/types";
import { BOSS_HIT_MS, bossHit, bossStrain, hitOf, resetBossHits, useBossHits } from "@/app/store/bossHitStore";

const item = (id: string, done = false): Item => ({ id, text: id, done });
const hits = () => useBossHits.getState();

beforeEach(() => {
  vi.useFakeTimers();
  resetBossHits();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("hitOf: what a change of a day does to the boss", () => {
  it("a task that was pending and is now done is a blow", () => {
    expect(hitOf({ status: "in-progress", items: [item("a"), item("b")] }, { status: "in-progress", items: [item("a", true), item("b")] })).toBe("task");
  });

  it("the change that completes the day is the hard one, with or without tasks", () => {
    expect(hitOf({ status: "in-progress", items: [item("a", true), item("b")] }, { status: "done", items: [item("a", true), item("b", true)] })).toBe("day");
    expect(hitOf({ status: "empty" }, { status: "done" })).toBe("day");
    expect(hitOf({ status: "ghost" }, { status: "done" })).toBe("day");
  });

  it("a day that was already done doesn't hit again", () => {
    expect(hitOf({ status: "done", items: [item("a", true)] }, { status: "done", items: [item("a", true)] })).toBeNull();
  });

  it("adding, erasing, renaming, moving in or unchecking tasks does nothing", () => {
    const before = { status: "in-progress" as const, items: [item("a", true), item("b")] };
    expect(hitOf(before, { status: "in-progress", items: [...before.items, item("c")] })).toBeNull();
    expect(hitOf(before, { status: "in-progress", items: [item("b")] })).toBeNull();
    expect(hitOf(before, { status: "in-progress", items: [item("a", true), { ...item("b"), text: "otra" }] })).toBeNull();
    expect(hitOf(before, { status: "in-progress", items: [item("a"), item("b")] })).toBeNull();
    // A done task that arrives from another day was not done here.
    expect(hitOf(before, { status: "in-progress", items: [...before.items, item("z", true)] })).toBeNull();
    expect(hitOf({ status: "empty" }, { status: "in-progress", items: [item("a")] })).toBeNull();
  });

  it("unmarking a day does nothing", () => {
    expect(hitOf({ status: "done" }, { status: "empty" })).toBeNull();
  });
});

describe("bossHit: the blow shows for a moment", () => {
  it("counts it, shows it and lets it pass", () => {
    expect(hits()).toEqual({ count: 0, kind: null });
    bossHit("task");
    expect(hits()).toEqual({ count: 1, kind: "task" });
    vi.advanceTimersByTime(BOSS_HIT_MS - 1);
    expect(hits().kind).toBe("task");
    vi.advanceTimersByTime(1);
    expect(hits()).toEqual({ count: 1, kind: null });
  });

  it("a second blow before the first one passes starts again, and lasts its own time", () => {
    bossHit("task");
    vi.advanceTimersByTime(BOSS_HIT_MS - 100);
    bossHit("day");
    expect(hits()).toEqual({ count: 2, kind: "day" });
    vi.advanceTimersByTime(BOSS_HIT_MS - 1);
    expect(hits().kind).toBe("day");
    vi.advanceTimersByTime(1);
    expect(hits()).toEqual({ count: 2, kind: null });
  });
});

describe("bossStrain: how badly the fight goes for it", () => {
  it("is fine above half its HP, sweats from half, shakes with a quarter left", () => {
    expect(bossStrain(34, 34)).toBe(0);
    expect(bossStrain(18, 34)).toBe(0);
    expect(bossStrain(17, 34)).toBe(1);
    expect(bossStrain(9, 34)).toBe(1);
    expect(bossStrain(8, 34)).toBe(2);
    expect(bossStrain(1, 34)).toBe(2);
  });

  it("a beaten boss, or a week without a fight, shows none", () => {
    expect(bossStrain(0, 34)).toBe(0);
    expect(bossStrain(0, 0)).toBe(0);
  });
});
