import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrackTasksModal } from "@/app/features/tasks/TrackTasksModal";
import type { Cell, Track } from "@/app/lib/types";

// Monday 14 to Sunday 20 of December 2026.
const WEEK = "2026-W51";
const { track, cells } = vi.hoisted(() => {
  const track: Track = {
    id: "uni",
    name: "Universidad",
    color: "#3B82F6",
    icon: "📚",
    weeklyTarget: 5,
    createdAt: 0,
    order: 0,
    config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
  };
  const day = (dayIndex: number, done: boolean[]): Cell => ({
    id: `uni_2026-W51_${dayIndex}`,
    trackId: "uni",
    weekId: "2026-W51",
    dayIndex,
    status: done.every(Boolean) ? "done" : "in-progress",
    items: done.map((isDone, i) => ({ id: `${dayIndex}-${i}`, text: `Tarea ${dayIndex}.${i}`, done: isDone })),
  });
  // Monday: all done. Tuesday: one left. Thursday: all done. Saturday: one to do.
  const list = [day(0, [true, true]), day(1, [true, false]), day(3, [true]), day(5, [false])];
  return { track, cells: Object.fromEntries(list.map((cell) => [cell.id, cell])) };
});

// Rendered to HTML without a browser: the stores only have to hold this data.
vi.mock("@/app/store/trackStore", () => ({
  useTrackStore: (select?: (state: { tracks: Track[] }) => unknown) => {
    const state = { tracks: [track] };
    return select ? select(state) : state;
  },
}));
vi.mock("@/app/store/gridStore", () => ({ useGridStore: () => ({ cells }) }));
vi.mock("@/app/store/uiStore", () => ({ useUIStore: () => ({}) }));
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

/** The window as it opens on a day of December 2026, at eleven in the morning here. */
function openedOn(dayOfMonth: number): string {
  vi.setSystemTime(new Date(2026, 11, dayOfMonth, 11, 0));
  return renderToStaticMarkup(<TrackTasksModal track={track} weekId={WEEK} />);
}

const folded = (html: string) => [...html.matchAll(/data-day-folded="(\d)"/g)].map(([, day]) => Number(day));
const open = (html: string) => [...html.matchAll(/data-day="(\d)"/g)].map(([, day]) => Number(day));

describe("TrackTasksModal: the days of the week it opens", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a day behind with everything done is one line, which says how many", () => {
    const html = openedOn(17);
    expect(folded(html)).toEqual([0]);
    expect(html).toMatch(/data-day-folded="0"[^>]*>.*?2 hechas/);
    expect(html).not.toContain("Tarea 0.0");
  });

  it("a day behind with something left to do stays open", () => {
    const html = openedOn(17);
    expect(open(html)).toContain(1);
    expect(html).toContain("Tarea 1.1");
  });

  it("today is open even with everything done, and says it is today", () => {
    const html = openedOn(17);
    expect(open(html)).toEqual([1, 3, 5]);
    expect(html).toMatch(/data-day="3" data-today="true"/);
    expect(html.match(/data-today=/g)).toHaveLength(1);
    expect(html).toContain("Tarea 3.0");
  });

  it("the days to come are open", () => {
    expect(open(openedOn(14))).toEqual([0, 1, 3, 5]);
    expect(folded(openedOn(14))).toEqual([]);
  });

  it("a week that is over folds its finished days, and none is today", () => {
    const html = openedOn(24);
    expect(folded(html)).toEqual([0, 3]);
    expect(open(html)).toEqual([1, 5]);
    expect(html).not.toContain("data-today=");
  });

  it("a week still to come folds nothing", () => {
    const html = openedOn(10);
    expect(folded(html)).toEqual([]);
    expect(html).not.toContain("data-today=");
  });

  it("a day with one task done says it in the singular", () => {
    expect(openedOn(24)).toMatch(/data-day-folded="3"[^>]*>.*?1 hecha</);
  });
});
