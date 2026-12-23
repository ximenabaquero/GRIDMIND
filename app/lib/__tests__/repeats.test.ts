import { describe, expect, it } from "vitest";
import type { Cell, Item, RepeatRule, Track } from "@/app/lib/types";
import {
  cellWithItems,
  changeRule,
  followRules,
  instanceId,
  keepRepeats,
  newRule,
  planDay,
  planWeek,
  projectCells,
  removedRepeats,
  repeatOf,
  repeatsOf,
  skipDay,
  weekDateKeys,
  withRepeats,
} from "@/app/lib/repeats";

// The week of these tests: Monday 21 to Sunday 27 of December 2026. Today is Tuesday 22.
const WEEK = "2026-W52";
const NEXT_WEEK = "2026-W53";
const MON = "2026-12-21";
const TUE = "2026-12-22";
const WED = "2026-12-23";
const TODAY = TUE;

const rule = (over: Partial<RepeatRule> = {}): RepeatRule => ({
  id: "r1",
  text: "Repasar apuntes",
  days: [0, 1, 2, 3, 4],
  start: MON,
  ...over,
});

const task = (id: string, text = id, done = false): Item => ({ id, text, done });
const given = (r: RepeatRule, dateKey: string, over: Partial<Item> = {}): Item => ({
  id: instanceId(r.id, dateKey),
  text: r.text,
  done: false,
  ...over,
});

const day = (dateKey: string, dayIndex: number) => ({ dateKey, dayIndex, todayKey: TODAY });

const track = (id: string, repeats?: RepeatRule[], kind: "task-based" | "session-based" = "task-based"): Track => ({
  id,
  name: id,
  color: "#8B5CF6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind, reflectionLevel: "none", reflectionFields: {}, ...(repeats ? { repeats } : {}) },
});

const cell = (trackId: string, weekId: string, dayIndex: number, items?: Item[], status: Cell["status"] = "empty"): Cell => ({
  id: `${trackId}_${weekId}_${dayIndex}`,
  trackId,
  weekId,
  dayIndex,
  status,
  items,
});
const byId = (...cells: Cell[]) => Object.fromEntries(cells.map((c) => [c.id, c]));

describe("the id of a repeated task", () => {
  it("says its rule and its day, and comes back from the id", () => {
    const id = instanceId("aB3dE6gH", MON);
    expect(id).toBe("rep-aB3dE6gH-20261221");
    expect(repeatOf(id)).toEqual({ ruleId: "aB3dE6gH", dateKey: MON });
  });

  it("is not the id of a task the user wrote", () => {
    expect(repeatOf("Xk29LmQp01Zt")).toBeNull();
    expect(repeatOf("rep-")).toBeNull();
    expect(repeatOf("rep-abc-2026")).toBeNull();
  });

  it("knows the dates of a week, Monday first", () => {
    expect(weekDateKeys(WEEK)).toEqual([MON, TUE, WED, "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(weekDateKeys(NEXT_WEEK)[0]).toBe("2026-12-28");
    expect(weekDateKeys(NEXT_WEEK)[4]).toBe("2027-01-01");
  });
});

describe("planDay", () => {
  it("gives a day the task of its rule, unchecked and after the ones it has", () => {
    const own = task("a", "Leer cap. 5");
    expect(planDay([own], day(TUE, 1), [rule()])).toEqual([own, given(rule(), TUE)]);
  });

  it("returns the list itself when the day already has it", () => {
    const items = [given(rule(), TUE)];
    expect(planDay(items, day(TUE, 1), [rule()])).toBe(items);
    const none: Item[] = [];
    expect(planDay(none, day(TUE, 1), [])).toBe(none);
  });

  it("gives nothing on a day the rule doesn't have, before it starts, or that the user took away", () => {
    const items: Item[] = [];
    expect(planDay(items, day("2026-12-26", 5), [rule()])).toBe(items);
    expect(planDay(items, day(TUE, 1), [rule({ start: WED })])).toBe(items);
    expect(planDay(items, day(TUE, 1), [rule({ skips: [TUE] })])).toBe(items);
  });

  it("gives the task once, however many times it is planned", () => {
    const once = planDay([], day(TUE, 1), [rule()]);
    expect(planDay(once, day(TUE, 1), [rule()])).toBe(once);
  });

  it("gives one task per rule, in the order of the rules", () => {
    const other = rule({ id: "r2", text: "Taller de cálculo", days: [1] });
    expect(planDay([], day(TUE, 1), [rule(), other]).map((i) => i.text)).toEqual([
      "Repasar apuntes",
      "Taller de cálculo",
    ]);
  });

  it("gives a day that has passed the task it missed, so it is pending", () => {
    expect(planDay([], day(MON, 0), [rule()])).toEqual([given(rule(), MON)]);
  });

  describe("from today on", () => {
    it("takes away the unchecked task of a rule that was stopped", () => {
      const own = task("a");
      expect(planDay([own, given(rule(), TUE)], day(TUE, 1), [])).toEqual([own]);
      expect(planDay([own, given(rule(), WED)], day(WED, 2), [])).toEqual([own]);
    });

    it("takes away the unchecked task of a rule that no longer has that day", () => {
      expect(planDay([given(rule(), TUE)], day(TUE, 1), [rule({ days: [0] })])).toEqual([]);
    });

    it("keeps an unchecked one that has files, whatever became of its rule", () => {
      const key = "u/0b8f6f0e-3c1d-4f6a-9a55-1f2e3d4c5b6a/c3d2e1f0-a9b8-4c7d-8e6f-5a4b3c2d1e0f/informe.pdf";
      const file = { id: "f1", name: "informe.pdf", size: 10, type: "application/pdf", key, at: 1 };
      const list = [given(rule(), TUE, { files: [file] })];
      // Taken away, its files would stay in the bucket with nothing pointing at them.
      expect(planDay(list, day(TUE, 1), [])).toBe(list);
      expect(planDay(list, day(TUE, 1), [rule({ days: [0] })])).toBe(list);
      // What only looks like a file keeps nothing.
      expect(planDay([given(rule(), TUE, { files: [{ ...file, key: "somewhere/else.pdf" }] })], day(TUE, 1), [])).toEqual([]);
    });

    it("keeps a checked one, whatever became of its rule", () => {
      const items = [given(rule(), TUE, { done: true, completedAt: 5 })];
      expect(planDay(items, day(TUE, 1), [])).toBe(items);
      expect(planDay(items, day(TUE, 1), [rule({ days: [0] })])).toBe(items);
    });

    it("leaves alone a task that was moved here from another day", () => {
      // Monday's task, taken to Wednesday: it is not the one the rule gave Wednesday.
      const moved = given(rule(), MON);
      expect(planDay([moved], day(WED, 2), [])).toEqual([moved]);
      expect(planDay([moved], day(WED, 2), [rule()])).toEqual([moved, given(rule(), WED)]);
    });

    it("gives the new text to a task still called as the rule was", () => {
      const renamed = rule({ text: "Repasar", was: ["Repasar apuntes"] });
      const before = given(rule(), TUE);
      expect(planDay([before], day(TUE, 1), [renamed])).toEqual([{ ...before, text: "Repasar" }]);
    });

    it("keeps the text the user gave one task by hand", () => {
      const renamed = rule({ text: "Repasar", was: ["Repasar apuntes"] });
      const items = [given(rule(), TUE, { text: "Repasar el tema 3" })];
      expect(planDay(items, day(TUE, 1), [renamed])).toBe(items);
    });

    it("doesn't rename forever when an old text is the text again", () => {
      const back = rule({ was: ["Repasar apuntes", "Repasar"] });
      const items = [given(rule(), TUE)];
      expect(planDay(items, day(TUE, 1), [back])).toBe(items);
    });
  });

  describe("in a day that has passed", () => {
    it("takes nothing away: what is pending there was pending then", () => {
      const items = [given(rule(), MON)];
      expect(planDay(items, day(MON, 0), [])).toBe(items);
      expect(planDay(items, day(MON, 0), [rule({ days: [4] })])).toBe(items);
    });

    it("doesn't rename either", () => {
      const items = [given(rule(), MON)];
      expect(planDay(items, day(MON, 0), [rule({ text: "Repasar", was: ["Repasar apuntes"] })])).toBe(items);
    });
  });
});

describe("followRules", () => {
  it("takes away and renames as planDay does, and adds nothing", () => {
    const own = [task("a")];
    expect(followRules(own, day(WED, 2), [rule()])).toBe(own);
    expect(followRules([own[0], given(rule(), WED)], day(WED, 2), [])).toEqual(own);
    const renamed = rule({ text: "Repasar tema 3", was: ["Repasar apuntes"] });
    expect(followRules([given(rule(), WED)], day(WED, 2), [renamed])).toEqual([given(renamed, WED)]);
  });

  it("leaves a day that has passed as it is", () => {
    const list = [given(rule(), MON)];
    expect(followRules(list, day(MON, 0), [])).toBe(list);
  });
});

describe("planWeek", () => {
  const everyDay = () => true;

  it("plans each day of the week for the tracks with rules", () => {
    const planned = planWeek([track("uni", [rule()])], WEEK, {}, TODAY, everyDay);
    expect(planned.map((p) => p.day.dateKey)).toEqual([MON, TUE, WED, "2026-12-24", "2026-12-25"]);
    expect(planned[0].cell).toEqual(cell("uni", WEEK, 0));
    expect(planned[0].items).toEqual([given(rule(), MON)]);
  });

  it("only looks at the days that are wanted", () => {
    const planned = planWeek([track("uni", [rule()])], WEEK, {}, TODAY, (d) => d.dateKey <= TODAY);
    expect(planned.map((p) => p.day.dateKey)).toEqual([MON, TUE]);
  });

  it("leaves out the days that are already as planned", () => {
    const done = cell("uni", WEEK, 1, [given(rule(), TUE)], "in-progress");
    const planned = planWeek([track("uni", [rule()])], WEEK, byId(done), TODAY, (d) => d.dateKey <= TODAY);
    expect(planned.map((p) => p.cell.id)).toEqual([`uni_${WEEK}_0`]);
  });

  it("starts from the cell a day has", () => {
    const own = task("a", "Leer cap. 5");
    const tuesday = cell("uni", WEEK, 1, [own], "in-progress");
    const [planned] = planWeek([track("uni", [rule({ days: [1] })])], WEEK, byId(tuesday), TODAY, everyDay);
    expect(planned.cell).toBe(tuesday);
    expect(planned.items).toEqual([own, given(rule(), TUE)]);
  });

  it("gives nothing to a track without checklists, nor to an archived one", () => {
    const session = track("guitar", [rule()], "session-based");
    const archived = { ...track("old", [rule()]), archivedAt: 1 };
    expect(planWeek([session, archived], WEEK, {}, TODAY, everyDay)).toEqual([]);
    expect(repeatsOf(session)).toEqual([]);
    expect(repeatsOf(track("uni", [rule()]))).toEqual([rule()]);
  });

  it("cleans a track whose last rule was stopped", () => {
    const today = cell("uni", WEEK, 1, [given(rule(), TUE)], "in-progress");
    const [planned] = planWeek([track("uni")], WEEK, byId(today), TODAY, everyDay);
    expect(planned.items).toEqual([]);
  });
});

describe("projectCells", () => {
  const tracks = [track("uni", [rule()])];

  it("shows the days to come with their tasks, and leaves today and before as they are", () => {
    const cells = projectCells({}, tracks, [WEEK], TODAY);
    expect(Object.keys(cells).sort()).toEqual([`uni_${WEEK}_2`, `uni_${WEEK}_3`, `uni_${WEEK}_4`]);
    expect(cells[`uni_${WEEK}_2`]).toEqual(cell("uni", WEEK, 2, [given(rule(), WED)], "in-progress"));
  });

  it("shows every day of a week to come", () => {
    const cells = projectCells({}, tracks, [NEXT_WEEK], TODAY);
    expect(Object.keys(cells)).toHaveLength(5);
    expect(cells[`uni_${NEXT_WEEK}_0`].items?.[0].id).toBe(instanceId("r1", "2026-12-28"));
  });

  it("shows nothing in a week that has passed", () => {
    const cells = {};
    expect(projectCells(cells, tracks, ["2026-W51"], TODAY)).toBe(cells);
  });

  it("returns the cells themselves when they are already as planned", () => {
    const once = projectCells({}, tracks, [WEEK, NEXT_WEEK], TODAY);
    expect(projectCells(once, tracks, [WEEK, NEXT_WEEK], TODAY)).toBe(once);
  });

  it("keeps what a day to come already has, and reopens one that was complete", () => {
    const own = task("a", "Entregar taller", true);
    const wednesday = cell("uni", WEEK, 2, [own], "done");
    const cells = projectCells(byId({ ...wednesday, completedAt: 9 }), tracks, [WEEK], TODAY);
    expect(cells[wednesday.id]).toMatchObject({ items: [own, given(rule(), WED)], status: "in-progress" });
    expect(cells[wednesday.id].completedAt).toBeUndefined();
  });

  it("leaves the cells it is told to skip", () => {
    const skipped = `uni_${WEEK}_2`;
    const cells = projectCells({}, tracks, [WEEK], TODAY, (id) => id === skipped);
    expect(Object.keys(cells).sort()).toEqual([`uni_${WEEK}_3`, `uni_${WEEK}_4`]);
  });

  it("gives a list its status as any other change of a checklist does", () => {
    const base = cell("uni", WEEK, 2, [], "empty");
    expect(cellWithItems(base, [task("a")]).status).toBe("in-progress");
    expect(cellWithItems({ ...base, status: "in-progress" }, []).status).toBe("empty");
    expect(cellWithItems({ ...base, completedAt: 3 }, [task("a", "a", true)])).toMatchObject({ status: "done", completedAt: 3 });
  });
});

describe("the rules", () => {
  it("a new one has an id of letters and digits, its days in order and its text trimmed", () => {
    const made = newRule("  Repasar apuntes ", [4, 0, 2, 2], TODAY);
    expect(made).toMatchObject({ text: "Repasar apuntes", days: [0, 2, 4], start: TODAY });
    expect(made.id).toMatch(/^[A-Za-z0-9]{8}$/);
    expect(repeatOf(instanceId(made.id, TODAY))).toEqual({ ruleId: made.id, dateKey: TODAY });
  });

  it("changeRule returns the rule itself when nothing changes", () => {
    const r = rule();
    expect(changeRule(r, { text: " Repasar apuntes ", days: [4, 3, 2, 1, 0] }, TODAY)).toBe(r);
  });

  it("another text is remembered, so the tasks to come can take the new one", () => {
    const renamed = changeRule(rule(), { text: "Repasar", days: [0, 1, 2, 3, 4] }, TODAY);
    expect(renamed).toMatchObject({ text: "Repasar", was: ["Repasar apuntes"], start: MON });
  });

  it("forgets a text that is the text again, and the oldest ones", () => {
    const back = changeRule(rule({ text: "Repasar", was: ["Repasar apuntes"] }), { text: "Repasar apuntes", days: [0, 1, 2, 3, 4] }, TODAY);
    expect(back.was).toEqual(["Repasar"]);
    let r = rule({ text: "t0" });
    for (let i = 1; i <= 8; i++) r = changeRule(r, { text: `t${i}`, days: r.days }, TODAY);
    expect(r.was).toEqual(["t3", "t4", "t5", "t6", "t7"]);
  });

  it("other days start today: the days that have passed get nothing for them", () => {
    const widened = changeRule(rule({ days: [3] }), { text: "Repasar apuntes", days: [0, 3] }, TODAY);
    expect(widened).toMatchObject({ days: [0, 3], start: TODAY });
    expect(widened.was).toBeUndefined();
    // Monday is now one of its days, and it passed: nothing for it.
    expect(planDay([], day(MON, 0), [widened])).toEqual([]);
  });

  it("other days don't bring forward a rule that starts later", () => {
    const later = changeRule(rule({ start: "2026-12-28" }), { text: "Repasar apuntes", days: [0] }, TODAY);
    expect(later.start).toBe("2026-12-28");
  });

  it("skipDay: the rule doesn't give that day its task again", () => {
    const rules = [rule(), rule({ id: "r2", days: [1] })];
    const skipped = skipDay(rules, ["r1"], { dateKey: TUE, dayIndex: 1 }, MON);
    expect(skipped[0].skips).toEqual([TUE]);
    expect(skipped[1]).toBe(rules[1]);
    expect(planDay([], day(TUE, 1), skipped).map((i) => i.id)).toEqual([instanceId("r2", TUE)]);
  });

  it("skipDay drops the skips of weeks that are never planned again", () => {
    const rules = [rule({ skips: ["2026-12-14", "2026-12-18", MON] })];
    expect(skipDay(rules, ["r1"], { dateKey: TUE, dayIndex: 1 }, MON)[0].skips).toEqual([MON, TUE]);
  });

  it("skipDay returns the rules themselves when none of them gives that day a task", () => {
    const rules = [rule({ days: [0] }), rule({ id: "r2", skips: [TUE] })];
    expect(skipDay(rules, ["r1", "r2", "gone"], { dateKey: TUE, dayIndex: 1 }, MON)).toBe(rules);
  });

  it("removedRepeats: the rules whose task of the day is no longer in its list", () => {
    const own = task("a");
    const moved = given(rule({ id: "r3" }), MON);
    const before = [own, given(rule(), TUE), given(rule({ id: "r2" }), TUE), moved];
    expect(removedRepeats(before, [own, given(rule({ id: "r2" }), TUE)], TUE)).toEqual(["r1"]);
    expect(removedRepeats(before, before, TUE)).toEqual([]);
    expect(removedRepeats(undefined, [], TUE)).toEqual([]);
  });

  it("withRepeats sets the rules of a config, or leaves it without them", () => {
    const config = track("uni").config;
    expect(withRepeats(config, [rule()]).repeats).toEqual([rule()]);
    expect("repeats" in withRepeats(withRepeats(config, [rule()]), [])).toBe(false);
    expect("repeats" in withRepeats(config, undefined)).toBe(false);
    expect(config.repeats).toBeUndefined();
  });

  it("keepRepeats: a form keeps the rules the track has now, unless it stops having checklists", () => {
    const now = track("uni", [rule()]).config;
    const fromForm = { ...track("uni", [rule({ text: "viejo" })]).config, taskMode: { mustHaveItems: true } };
    expect(keepRepeats(fromForm, now)).toEqual({ ...fromForm, repeats: [rule()] });
    expect(keepRepeats(track("uni").config, now).repeats).toEqual([rule()]);
    expect("repeats" in keepRepeats(track("uni", [rule()], "session-based").config, now)).toBe(false);
    expect("repeats" in keepRepeats(fromForm, undefined)).toBe(false);
  });
});
