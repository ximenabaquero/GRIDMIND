import type { DbRow, ExportRows } from "@/app/features/export/exportData";

// Rows as Supabase returns them (snake_case, with user_id), shared by the export tests.
// 2026-W51 is the week of Monday 14 December 2026; 2026-W53 ends in January 2027.

const USER_ID = "00000000-0000-4000-8000-000000000001";
const CREATED = Date.UTC(2026, 0, 1);

const track = (id: string, name: string, order: number, extra: DbRow = {}): DbRow => ({
  id,
  user_id: USER_ID,
  name,
  type: null,
  color: "#8B5CF6",
  icon: "🎸",
  weekly_target: 5,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
  created_at: CREATED,
  archived_at: null,
  order,
  ...extra,
});

const cell = (trackId: string, weekId: string, dayIndex: number, status: string, extra: DbRow = {}): DbRow => ({
  id: `${trackId}_${weekId}_${dayIndex}`,
  user_id: USER_ID,
  track_id: trackId,
  week_id: weekId,
  day_index: dayIndex,
  status,
  completed_at: status === "done" ? CREATED + 1000 : null,
  session: null,
  items: null,
  reflection: null,
  ...extra,
});

export const GUITAR_NOTE = 'Escalas, arpegios y "Asturias"\nMañana: +5 BPM';

/** Deliberately out of order: the export sorts it. */
export const rows: ExportRows = {
  tracks: [
    // Archived: still the user's data.
    track("piano", "Piano", 9, { archived_at: CREATED + 5000, type: "practice" }),
    track("uni", "Universidad", 1),
    track("guitar", "Guitarra", 0, {
      type: "practice",
      config: {
        kind: "session-based",
        sessionMode: { hasTimer: true },
        reflectionLevel: "optional",
        reflectionFields: { hasMetric: true, hasNotes: true, metricLabel: "BPM" },
      },
    }),
  ],
  cells: [
    // Friday of 2026-W53 is 1 January 2027; 45 s round to 1 minute.
    cell("piano", "2026-W53", 4, "done", { session: { duration: 45, startedAt: CREATED } }),
    // Done by hand, without a list.
    cell("uni", "2026-W51", 5, "done"),
    // A missed day with a note that a spreadsheet would run as a formula.
    cell("guitar", "2026-W51", 2, "ghost", { reflection: { notes: "=SUM(A1:A9)" } }),
    // Marks left by a day that was unmarked or missed: nothing to list.
    cell("uni", "2026-W51", 1, "empty", { items: [] }),
    cell("uni", "2026-W50", 3, "ghost"),
    cell("uni", "2026-W51", 0, "in-progress", {
      items: [
        { id: "a", text: "Leer cap. 6", done: true, completedAt: CREATED + 2000 },
        { id: "b", text: 'Taller "integrales", parte 2', done: false },
      ],
    }),
    cell("guitar", "2026-W51", 0, "done", {
      session: { duration: 1800, startedAt: CREATED },
      reflection: { metric: 92, notes: GUITAR_NOTE, feeling: "flow", rating: 5 },
    }),
  ],
  bossResults: [
    { user_id: USER_ID, week_id: "2026-W50", pct: 95, tier: "wounded", done_cells: 19, total_target: 20, resolved_at: CREATED + 9000, seen_at: null },
    { user_id: USER_ID, week_id: "2026-W49", pct: 100, tier: "victory", done_cells: 20, total_target: 20, resolved_at: CREATED + 8000, seen_at: CREATED + 8500 },
  ],
};

export { USER_ID, CREATED };
