"use client";
// Dev-only QA harness. Renders real GridMind components with mock data (no Supabase),
// so the main flows can be screenshotted without authenticating. Production answers a real 404 (see layout.tsx).
import { useEffect, useState } from "react";
import { notFound } from "next/navigation";
import type { Track, Cell, BossResultData } from "@/app/lib/types";
import { getDayIndexUTC, getWeekId, getWeekIdUTC } from "@/app/lib/types";
import { deriveItemStatus } from "@/app/lib/cellStatus";
import { useTrackStore } from "@/app/store/trackStore";
import { useGridStore } from "@/app/store/gridStore";
import { useUIStore } from "@/app/store/uiStore";
import { GridRow } from "@/app/features/grid/GridRow";
import { ModalController } from "@/app/components/ModalController";
import { DayModal } from "@/app/features/calendar/DayModal";
import { PixelKitSheet } from "./PixelKitSheet";

const WEEK_ID = getWeekId(new Date());

const trackTask: Track = {
  id: "t-task",
  name: "Gym",
  color: "#10B981",
  icon: "💪",
  weeklyTarget: 5,
  config: {
    kind: "task-based",
    reflectionLevel: "optional",
    reflectionFields: { hasRating: true, hasNotes: true },
    taskMode: { mustHaveItems: false },
  },
  createdAt: 0,
  order: 0,
};

const trackSession: Track = {
  id: "t-sess",
  name: "Guitar",
  color: "#8B5CF6",
  icon: "🎸",
  weeklyTarget: 7,
  config: {
    kind: "session-based",
    reflectionLevel: "optional",
    reflectionFields: { hasRating: true, hasMetric: true, metricLabel: "BPM" },
    sessionMode: { hasTimer: true },
  },
  createdAt: 0,
  order: 1,
};

const trackUni: Track = {
  id: "t-uni",
  name: "University",
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
  createdAt: 0,
  order: 2,
};

const TRACKS = [trackTask, trackSession, trackUni];

function cell(track: Track, day: number, status: Cell["status"], items?: Cell["items"]): Cell {
  return {
    id: `${track.id}_${WEEK_ID}_${day}`,
    trackId: track.id,
    weekId: WEEK_ID,
    dayIndex: day,
    status,
    items,
    ...(status === "done" ? { completedAt: 1 } : {}),
  };
}

// Gym row: done / in-progress / empty / done / empty (+ 2 bonus days)
const gymCells: (Cell | null)[] = [
  cell(trackTask, 0, "done", [{ id: "a", text: "Bench", done: true }, { id: "b", text: "Squat", done: true }]),
  cell(trackTask, 1, "in-progress", [{ id: "c", text: "Run 5k", done: true }, { id: "d", text: "Abs", done: false }]),
  cell(trackTask, 2, "empty"),
  cell(trackTask, 3, "done"),
  cell(trackTask, 4, "empty"),
  cell(trackTask, 5, "empty"),
  cell(trackTask, 6, "empty"),
];

// Guitar row: session done (with metric) + ghosts
const guitarCells: (Cell | null)[] = [
  { ...cell(trackSession, 0, "done"), reflection: { metric: 92, rating: 5 }, session: { duration: 1800, startedAt: 0 } },
  cell(trackSession, 1, "ghost"),
  cell(trackSession, 2, "done"),
  cell(trackSession, 3, "empty"),
  cell(trackSession, 4, "ghost"),
  cell(trackSession, 5, "empty"),
  cell(trackSession, 6, "empty"),
];

const CELLS_MAP: Record<string, Cell> = {};
for (const c of [...gymCells, ...guitarCells]) if (c) CELLS_MAP[c.id] = c;
// Seed a few tasks for the TrackTasksModal (Gym) across days
CELLS_MAP[`t-task_${WEEK_ID}_0`] = cell(trackTask, 0, "done", [
  { id: "a", text: "Bench press", done: true },
  { id: "b", text: "Squats", done: true },
]);
CELLS_MAP[`t-task_${WEEK_ID}_2`] = cell(trackTask, 2, "in-progress", [
  { id: "e", text: "Deadlift", done: false },
  { id: "f", text: "Pull-ups", done: true },
]);

// The day the calendar's window shows here. It reads it from the cells of the store, as it
// reads the calendar's: a change made in it shows.
const DAY_KEY = "2026-07-03";
const DAY_WEEK = getWeekIdUTC(2026, 6, 3);
const DAY_INDEX = getDayIndexUTC(2026, 6, 3);
const DAY_CELL_ID = `${trackTask.id}_${DAY_WEEK}_${DAY_INDEX}`;
CELLS_MAP[DAY_CELL_ID] = {
  id: DAY_CELL_ID,
  trackId: trackTask.id,
  weekId: DAY_WEEK,
  dayIndex: DAY_INDEX,
  status: "done",
  completedAt: 1,
  items: [
    { id: "a", text: "Bench press", done: true },
    { id: "b", text: "Squats", done: false },
  ],
};

const bossVictory: BossResultData = { weekId: WEEK_ID, pct: 100, tier: "victory", doneCells: 24, totalTarget: 24 };
const bossWounded: BossResultData = { weekId: WEEK_ID, pct: 75, tier: "wounded", doneCells: 18, totalTarget: 24 };
const bossDefeat: BossResultData = { weekId: WEEK_ID, pct: 42, tier: "defeat", doneCells: 10, totalTarget: 24 };

// The activity modal stores each change of a list as it is made, and here there is no
// database: this only keeps it in the store.
const editTasks: ReturnType<typeof useGridStore.getState>["editTasks"] = async (cell, change) => {
  const { cells } = useGridStore.getState();
  const items = change((cells[cell.id] ?? cell).items ?? []);
  const next: Cell = { ...cell, items, status: deriveItemStatus(items, cell.status) };
  useGridStore.setState({ cells: { ...cells, [cell.id]: next } });
  return next;
};

function Btn({ id, onClick, children }: { id: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      data-testid={id}
      onClick={onClick}
      className="pixel-btn pixel-btn-sm pixel-btn-quiet"
    >
      {children}
    </button>
  );
}

export default function PreviewPage() {
  // Dev-only harness: never served by a production build (layout.tsx already 404s on the
  // server; this is a second guard).
  if (process.env.NODE_ENV === "production") notFound();
  const [showDay, setShowDay] = useState(false);
  const { openActivityModal, openTrackTasksModal, openBossResultModal } = useUIStore();
  // Seeded once the mock tracks are in the store (read back from it, not mirrored in local state).
  const seeded = useTrackStore((s) => s.tracks === TRACKS);
  const cells = useGridStore((s) => s.cells);

  useEffect(() => {
    useTrackStore.setState({ tracks: TRACKS, status: "ready", loaded: true, error: null });
    useGridStore.setState({ cells: CELLS_MAP, weekId: WEEK_ID, loading: false, editTasks });
  }, []);

  if (!seeded) return null;

  const noop = () => {};
  const rows: { track: Track; cells: (Cell | null)[] }[] = [
    { track: trackTask, cells: gymCells },
    { track: trackSession, cells: guitarCells },
  ];

  return (
    <div className="min-h-screen bg-bg-base text-text-primary">
      <div className="max-w-3xl mx-auto px-4 py-8 flex flex-col gap-8">
        <h1 className="font-pixel text-2xl leading-7">GridMind — Preview harness</h1>

        {/* Grid rows (cell states: done / in-progress / empty / ghost / bonus) */}
        <section data-testid="grid-gallery" className="flex flex-col gap-3">
          <h2 className="font-pixel text-base leading-5 text-accent">Grid rows</h2>
          <div className="flex flex-col gap-2">
            {rows.map(({ track, cells }) => (
              <GridRow
                key={track.id}
                track={track}
                cells={cells}
                todayIndex={0}
                streak={3}
                onCellClick={noop}
                onTrackClick={noop}
                onDragHandlePointerDown={noop}
              />
            ))}
          </div>
        </section>

        {/* Modal launchers */}
        <section className="flex flex-wrap gap-3">
          <Btn id="open-activity-task" onClick={() => openActivityModal(trackTask, cell(trackTask, 4, "empty"))}>
            Activity (task)
          </Btn>
          <Btn id="open-activity-session" onClick={() => openActivityModal(trackSession, cell(trackSession, 5, "empty"))}>
            Activity (session)
          </Btn>
          <Btn id="open-track-tasks" onClick={() => openTrackTasksModal(trackTask, WEEK_ID)}>
            Track tasks
          </Btn>
          <Btn id="open-day" onClick={() => setShowDay(true)}>
            Day modal
          </Btn>
          <Btn id="open-boss-victory" onClick={() => openBossResultModal(bossVictory)}>
            Boss: victory
          </Btn>
          <Btn id="open-boss-wounded" onClick={() => openBossResultModal(bossWounded)}>
            Boss: wounded
          </Btn>
          <Btn id="open-boss-defeat" onClick={() => openBossResultModal(bossDefeat)}>
            Boss: defeat
          </Btn>
        </section>

        {/* The shared pieces of the pixel theme, in every state */}
        <PixelKitSheet />
      </div>

      <ModalController />
      {showDay && (
        <DayModal
          dateKey={DAY_KEY}
          cells={cells}
          onClose={() => setShowDay(false)}
        />
      )}
    </div>
  );
}
