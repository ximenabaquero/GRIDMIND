import { describe, expect, it } from "vitest";
import type { Cell, CellStatus, Item, Track } from "@/app/lib/types";
import { gridDayOf, selectOverdueTasks } from "@/app/features/today-panel/panelTasks";
import {
  BOSS_NEAR_CELLS,
  MAX_SUGGESTIONS,
  bossSuggestion,
  buildSuggestions,
  cellsToBeatBoss,
  describeSuggestion,
  isFreeDay,
  movedTasksMessage,
  nextFreeDay,
  rescheduleSuggestions,
  streakSuggestions,
} from "@/app/features/today-panel/suggestions";
import type { RescheduleSuggestion } from "@/app/features/today-panel/suggestions";

// Saturday of the week 2026-W51 (Mon 14 … Sun 20): two days are left, today and tomorrow.
const TODAY = "2026-12-19";
const MON = "2026-12-14", TUE = "2026-12-15", WED = "2026-12-16", THU = "2026-12-17", FRI = "2026-12-18", SUN = "2026-12-20";

const track = (id: string, name: string, weeklyTarget: number, order: number, extra: Partial<Track> = {}): Track => ({
  id,
  name,
  color: "#10B981",
  icon: "💪",
  weeklyTarget,
  createdAt: 0,
  order,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
  ...extra,
});
const guitar = track("guitar", "Guitar", 7, 0);
const gym = track("gym", "Gym", 5, 1);
const uni = track("uni", "Universidad", 5, 2);
const read = track("read", "Leer", 3, 3);
const tracks = [guitar, gym, uni, read];

const item = (text: string, isDone = false): Item => ({ id: text, text, done: isDone });
function cell(trackId: string, dateKey: string, status: CellStatus, items?: Item[]): Cell {
  const { weekId, dayIndex } = gridDayOf(dateKey);
  return { id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex, status, items };
}
const done = (trackId: string, ...dateKeys: string[]) => dateKeys.map((dateKey) => cell(trackId, dateKey, "done"));
const byId = (cells: Cell[]) => Object.fromEntries(cells.map((c) => [c.id, c]));

/** The week of the sample data the browser checks use: Gym and Universidad each have a
 *  task left behind; Gym has nothing today, Universidad does. */
const week = [
  ...done("guitar", MON, TUE, THU, FRI),
  ...done("gym", MON, WED, FRI),
  cell("gym", THU, "in-progress", [item("Pierna", true), item("Abdomen")]),
  ...done("uni", MON, TUE, FRI),
  cell("uni", WED, "in-progress", [item("Parcial física"), item("Resumen clase", true)]),
  cell("uni", TODAY, "in-progress", [item("Estudiar parcial"), item("Ejercicios 1-10", true)]),
  ...done("read", TUE, THU),
];
const streaks = { guitar: 2, gym: 3, uni: 0, read: 3 };
const overdueOf = (cells: Cell[], todayKey = TODAY) => selectOverdueTasks(cells, tracks, todayKey);
const suggest = (cells: Cell[], extra: Partial<Parameters<typeof buildSuggestions>[0]> = {}) =>
  buildSuggestions({ overdue: overdueOf(cells), tracks, cells: byId(cells), todayKey: TODAY, streaks, ...extra });

describe("nextFreeDay", () => {
  it("a free day has nothing in it: not started, without tasks", () => {
    expect(isFreeDay(cell("gym", TODAY, "empty"))).toBe(true);
    expect(isFreeDay(cell("gym", TODAY, "empty", []))).toBe(true);
    expect(isFreeDay(cell("gym", TODAY, "ghost"))).toBe(true);
    expect(isFreeDay(cell("gym", TODAY, "empty", [item("Abdomen")]))).toBe(false);
    expect(isFreeDay(cell("gym", TODAY, "in-progress"))).toBe(false);
    // A task added to a done day would open it again.
    expect(isFreeDay(cell("gym", TODAY, "done"))).toBe(false);
    expect(isFreeDay(cell("gym", TODAY, "done", [item("Abdomen", true)]))).toBe(false);
  });

  it("is today when today has nothing, or else the first day after it that has nothing", () => {
    expect(nextFreeDay(byId(week), "gym", TODAY)).toBe(TODAY);
    expect(nextFreeDay(byId(week), "uni", TODAY)).toBe(SUN);
    // From a Wednesday: Wednesday has tasks, Thursday is done, Friday is free.
    const midWeek = [cell("uni", WED, "in-progress", [item("a")]), ...done("uni", THU)];
    expect(nextFreeDay(byId(midWeek), "uni", WED)).toBe(FRI);
  });

  it("never goes back to a day before today, nor on to next week", () => {
    // Monday to Friday are empty, and past.
    const full = [cell("uni", TODAY, "in-progress", [item("a")]), cell("uni", SUN, "empty", [item("b")])];
    expect(nextFreeDay(byId(full), "uni", TODAY)).toBeNull();
    // On a Sunday with something in it there is no day left, however free next Monday is.
    expect(nextFreeDay(byId(full), "uni", SUN)).toBeNull();
    expect(nextFreeDay({}, "uni", SUN)).toBe(SUN);
  });
});

describe("rescheduleSuggestions", () => {
  it("offers each track with pending tasks its next free day of the week", () => {
    const suggestions = rescheduleSuggestions(overdueOf(week), tracks, byId(week), TODAY);
    expect(suggestions.map((s) => [s.kind, s.track.name, s.tasks.map((t) => t.item.text), s.toDate])).toEqual([
      ["reschedule", "Gym", ["Abdomen"], TODAY],
      ["reschedule", "Universidad", ["Parcial física"], SUN],
    ]);
  });

  it("puts first the track with the most pending tasks, and among equals the one higher in the grid", () => {
    const cells = [...week, cell("uni", THU, "in-progress", [item("Taller")]), cell("read", FRI, "in-progress", [item("Cap. 4")])];
    const suggestions = rescheduleSuggestions(overdueOf(cells), tracks, byId(cells), TODAY);
    expect(suggestions.map((s) => [s.track.name, s.tasks.length])).toEqual([["Universidad", 2], ["Gym", 1], ["Leer", 1]]);
    // Its tasks as the panel lists them: the newest day first.
    expect(suggestions[0].tasks.map((t) => t.item.text)).toEqual(["Taller", "Parcial física"]);
  });

  it("offers nothing to a track without a free day left this week", () => {
    const cells = [...week, cell("uni", SUN, "in-progress", [item("Repaso")]), ...done("gym", TODAY, SUN)];
    expect(rescheduleSuggestions(overdueOf(cells), tracks, byId(cells), TODAY)).toEqual([]);
  });

  it("offers nothing without pending tasks", () => {
    expect(rescheduleSuggestions([], tracks, byId(week), TODAY)).toEqual([]);
  });
});

describe("streakSuggestions", () => {
  const namesOf = (cells: Cell[], known: Record<string, number> = streaks, todayKey = TODAY) =>
    streakSuggestions(tracks, known, byId(cells), todayKey).map((s) => [s.track.name, s.weeks]);

  it("warns of the streak that needs every day that is left, today included", () => {
    // Gym: 3 of 5 done and two days left. Guitar (4 of 7) can't make it anymore, Leer
    // (2 of 3) has a day to spare and Universidad has no streak.
    expect(namesOf(week)).toEqual([["Gym", 3]]);
  });

  it("says nothing once today is done, or once the week has reached the target", () => {
    expect(namesOf([...week, ...done("gym", TODAY)])).toEqual([]);
    expect(namesOf([...done("gym", MON, TUE, WED, THU, FRI)])).toEqual([]);
  });

  it("says nothing of a streak with a day to spare, or of one that can't be saved", () => {
    expect(namesOf([...done("gym", MON, TUE, WED, THU)])).toEqual([]);
    expect(namesOf([...done("gym", MON, TUE)])).toEqual([]);
  });

  it("counts a day that is already done ahead of time", () => {
    // 3 done, Sunday among them: only today is left for the 2 that are missing.
    expect(namesOf([...done("gym", MON, WED, SUN)])).toEqual([]);
    // 4 done, Sunday among them: today is the only day left, and the only one missing.
    expect(namesOf([...done("gym", MON, WED, FRI, SUN)])).toEqual([["Gym", 3]]);
  });

  it("needs a streak that is known: none while they load, none for a track without one", () => {
    expect(namesOf(week, {})).toEqual([]);
    expect(namesOf(week, { gym: 0 })).toEqual([]);
  });

  it("works from any day of the week, the longest streak first", () => {
    // On a Wednesday with nothing done: Gym and Universidad (5 a week) need the 5 days left.
    expect(namesOf([], { gym: 2, uni: 6, read: 4, guitar: 9 }, WED)).toEqual([["Universidad", 6], ["Gym", 2]]);
  });

  it("leaves out an archived track and one without a weekly target", () => {
    const odd = [track("a", "Archivado", 2, 0, { archivedAt: 1 }), track("z", "Sin meta", 0, 1)];
    expect(streakSuggestions(odd, { a: 4, z: 4 }, {}, TODAY)).toEqual([]);
  });
});

describe("cellsToBeatBoss", () => {
  it("counts the done cells missing to reach the whole target", () => {
    expect(cellsToBeatBoss(27, 30)).toBe(3);
    expect(cellsToBeatBoss(0, 4)).toBe(4);
    expect(cellsToBeatBoss(30, 30)).toBe(0);
    expect(cellsToBeatBoss(35, 30)).toBe(0);
  });

  it("follows the rounding of the rule that settles the week", () => {
    // 199 of 200 is 99.5 %, which rounds to a victory; 198 isn't.
    expect(cellsToBeatBoss(199, 200)).toBe(0);
    expect(cellsToBeatBoss(198, 200)).toBe(1);
  });
});

describe("bossSuggestion", () => {
  const fighters = [gym, uni]; // 10 cells a week
  const boss = (cells: Cell[], todayKey = TODAY, of: Track[] = fighters) => {
    const suggestion = bossSuggestion(of, byId(cells), todayKey);
    return suggestion && [suggestion.track.name, suggestion.cellsLeft, suggestion.boss.name];
  };

  it("brings up the boss when a few done cells beat it, with the first track not done today", () => {
    const cells = [...done("gym", MON, TUE, WED, THU, FRI), ...done("uni", MON, TUE, WED)];
    expect(boss(cells)).toEqual(["Gym", 2, "La Distracción"]);
    // Gym is done today: Universidad is where to go on.
    expect(boss([...done("gym", MON, TUE, WED, THU, TODAY), ...done("uni", MON, TUE, WED)])).toEqual([
      "Universidad", 2, "La Distracción",
    ]);
  });

  it("says nothing while it is far, or once it is beaten", () => {
    expect(BOSS_NEAR_CELLS).toBe(3);
    expect(boss([...done("gym", MON, TUE, WED), ...done("uni", MON, TUE, WED)])).toBeNull();
    expect(boss([...done("gym", MON, TUE, WED, THU), ...done("uni", MON, TUE, WED)])?.[1]).toBe(3);
    expect(boss([...done("gym", MON, TUE, WED, THU, FRI), ...done("uni", MON, TUE, WED, THU, FRI)])).toBeNull();
    expect(boss([...done("gym", MON, TUE, WED, THU, FRI, TODAY), ...done("uni", MON, TUE, WED, THU, FRI)])).toBeNull();
  });

  it("says nothing when the days left aren't enough, or when everything is done today", () => {
    // On Sunday, 3 cells are missing and only 2 can still be done.
    const seven = [...done("gym", MON, TUE, WED, THU), ...done("uni", MON, TUE, WED)];
    expect(boss(seven, SUN)).toBeNull();
    expect(boss([...seven, ...done("gym", FRI)], SUN)).toEqual(["Gym", 2, "La Distracción"]);
    // 2 are missing and Sunday is enough for them, but there is nothing to do today.
    expect(boss([...done("gym", MON, TUE, WED, TODAY), ...done("uni", MON, TUE, WED, TODAY)])).toBeNull();
  });

  it("only counts the tracks of the fight, and done cells of this week", () => {
    const archived = track("old", "Piano", 3, 9, { archivedAt: 1 });
    const cells = [
      ...done("gym", MON, TUE, WED, THU, FRI),
      ...done("uni", MON, TUE, WED),
      ...done("old", MON, TUE, WED),
      // Last week's don't count.
      ...done("uni", "2026-12-10", "2026-12-11"),
    ];
    expect(boss(cells, TODAY, [archived, ...fighters])).toEqual(["Gym", 2, "La Distracción"]);
    expect(boss(cells, TODAY, [])).toBeNull();
  });
});

describe("buildSuggestions", () => {
  it("with the sample week: move Gym's pending task to today, and Gym's streak is at risk", () => {
    const suggestions = suggest(week);
    expect(suggestions.map((s) => [s.kind, s.track.name])).toEqual([["reschedule", "Gym"], ["streak", "Gym"]]);
    expect(suggestions.map((s) => describeSuggestion(s, TODAY))).toEqual([
      { icon: "💪", lead: "Gym", text: "1 tarea atrasada. Su próximo día libre es hoy.", action: "Pasarla a hoy" },
      { icon: "💪", lead: "Gym", text: "completa hoy o se corta tu racha de 3 semanas.", action: "Abrir hoy" },
    ]);
  });

  it("never more than two: one move and one notice, whatever else there is", () => {
    const cells = [...week, cell("read", FRI, "in-progress", [item("Cap. 4")])];
    const suggestions = suggest(cells, { streaks: { gym: 3, read: 5 } });
    expect(MAX_SUGGESTIONS).toBe(2);
    expect(suggestions.map((s) => [s.kind, s.track.name])).toEqual([["reschedule", "Gym"], ["streak", "Gym"]]);
  });

  it("without a notice, a second move takes its place; without a move, a second notice", () => {
    expect(suggest(week, { streaks: {} }).map((s) => [s.kind, s.track.name])).toEqual([
      ["reschedule", "Gym"],
      ["reschedule", "Universidad"],
    ]);

    // Nothing pending. Gym needs both days left for its streak; 8 of the 10 cells are done.
    const fighters = [gym, uni];
    const cells = [...done("gym", MON, TUE, WED), ...done("uni", MON, TUE, WED, THU, FRI)];
    const suggestions = buildSuggestions({ overdue: [], tracks: fighters, cells: byId(cells), todayKey: TODAY, streaks: { gym: 3 } });
    expect(suggestions.map((s) => [s.kind, s.track.name])).toEqual([["streak", "Gym"], ["boss", "Gym"]]);
  });

  it("suggests nothing when there is nothing to say", () => {
    expect(suggest([], { streaks: {} })).toEqual([]);
    // Everything in its day, no streak at risk, the boss far.
    const calm = [...done("gym", MON, TUE, WED, THU), cell("uni", TODAY, "in-progress", [item("Estudiar parcial")])];
    expect(suggest(calm)).toEqual([]);
  });

  it("keeps the move that is on its way as it was asked, and offers no other one meanwhile", () => {
    const [gymMove, uniMove] = rescheduleSuggestions(overdueOf(week), tracks, byId(week), TODAY);
    // Gym's task is already out of the pending list, on its way to today.
    const midMove = suggest(week, { overdue: overdueOf(week).filter((t) => t.track.id !== "gym"), rescheduling: gymMove });
    expect(midMove[0]).toBe(gymMove);
    expect(midMove.map((s) => [s.kind, s.track.name])).toEqual([["reschedule", "Gym"], ["streak", "Gym"]]);
    expect(midMove).not.toContainEqual(uniMove);
    // Also when nothing else is suggested.
    expect(suggest(week, { streaks: {}, rescheduling: uniMove })).toEqual([uniMove]);
  });
});

describe("the words of a suggestion", () => {
  const [gymMove, uniMove] = rescheduleSuggestions(overdueOf(week), tracks, byId(week), TODAY);

  it("a move says how many tasks and to which day: hoy, mañana or the weekday", () => {
    expect(describeSuggestion(uniMove, TODAY)).toEqual({
      icon: "💪",
      lead: "Universidad",
      text: "1 tarea atrasada. Su próximo día libre es mañana.",
      action: "Pasarla a mañana",
    });
    const three: RescheduleSuggestion = { ...gymMove, tasks: [...gymMove.tasks, ...gymMove.tasks, ...gymMove.tasks], toDate: SUN };
    // Seen from Thursday, Sunday is neither today nor tomorrow.
    expect(describeSuggestion(three, THU)).toMatchObject({
      text: "3 tareas atrasadas. Su próximo día libre es el domingo.",
      action: "Pasarlas al domingo",
    });
  });

  it("a streak says its length, in the singular too", () => {
    expect(describeSuggestion({ kind: "streak", track: gym, weeks: 1 }, TODAY).text).toBe(
      "completa hoy o se corta tu racha de 1 semana."
    );
  });

  it("the boss says the cells that are missing and which track to open", () => {
    const boss = { name: "La Distracción", emoji: "📱", flavor: "" };
    expect(describeSuggestion({ kind: "boss", track: uni, cellsLeft: 2, boss }, TODAY)).toEqual({
      icon: "📱",
      lead: "Jefe semanal",
      text: "te faltan 2 casillas para vencer a La Distracción.",
      action: "Abrir Universidad",
    });
    expect(describeSuggestion({ kind: "boss", track: uni, cellsLeft: 1, boss }, TODAY).text).toBe(
      "te falta 1 casilla para vencer a La Distracción."
    );
  });

  it("tells where the tasks went once they are moved", () => {
    expect(movedTasksMessage(gymMove, TODAY)).toBe("1 tarea de Gym pasó a hoy.");
    expect(movedTasksMessage({ ...uniMove, tasks: [...uniMove.tasks, ...uniMove.tasks] }, TODAY)).toBe(
      "2 tareas de Universidad pasaron a mañana."
    );
    expect(movedTasksMessage({ ...gymMove, toDate: SUN }, THU)).toBe("1 tarea de Gym pasó al domingo.");
  });
});
