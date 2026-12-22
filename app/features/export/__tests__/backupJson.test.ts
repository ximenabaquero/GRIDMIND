import { describe, expect, it } from "vitest";
import { BACKUP_VERSION, backupFileName, buildBackup, serializeBackup } from "@/app/features/export/backupJson";
import { cellDateKey, toExportData } from "@/app/features/export/exportData";
import type { ExportRows } from "@/app/features/export/exportData";
import { CREATED, GUITAR_NOTE, USER_ID, rows } from "./fixtures";

const EXPORTED_AT = new Date("2026-12-20T04:30:00.000Z");
const backupOf = (source: ExportRows) => buildBackup(toExportData(source), EXPORTED_AT);

describe("the backup", () => {
  const backup = backupOf(rows);

  it("says what it is: the app, the format's version and when it was made", () => {
    expect(Object.keys(backup)).toEqual(["app", "version", "exportedAt", "tracks", "cells", "bossResults"]);
    expect(backup.app).toBe("GridMind");
    expect(backup.version).toBe(1);
    expect(BACKUP_VERSION).toBe(1);
    expect(backup.exportedAt).toBe("2026-12-20T04:30:00.000Z");
  });

  it("has every track in the grid's order, archived ones included", () => {
    expect(backup.tracks.map((t) => t.name)).toEqual(["Guitarra", "Universidad", "Piano"]);
    expect(backup.tracks[0]).toEqual({
      id: "guitar",
      name: "Guitarra",
      type: "practice",
      color: "#8B5CF6",
      icon: "🎸",
      weeklyTarget: 5,
      order: 0,
      config: {
        kind: "session-based",
        sessionMode: { hasTimer: true },
        reflectionLevel: "optional",
        reflectionFields: { hasMetric: true, hasNotes: true, metricLabel: "BPM" },
      },
      createdAt: CREATED,
      archivedAt: null,
    });
    expect(backup.tracks[1].type).toBeNull();
    expect(backup.tracks[2].archivedAt).toBe(CREATED + 5000);
  });

  it("has every cell by day, with its tasks, session, metric and notes", () => {
    // Every stored cell is there, the empty and ghost ones too: it is a backup.
    expect(backup.cells.map((c) => c.id)).toEqual([
      "uni_2026-W50_3",
      "guitar_2026-W51_0",
      "uni_2026-W51_0",
      "uni_2026-W51_1",
      "guitar_2026-W51_2",
      "uni_2026-W51_5",
      "piano_2026-W53_4",
    ]);
    expect(backup.cells[1]).toEqual({
      id: "guitar_2026-W51_0",
      trackId: "guitar",
      weekId: "2026-W51",
      dayIndex: 0,
      date: "2026-12-14",
      status: "done",
      completedAt: CREATED + 1000,
      items: null,
      session: { duration: 1800, startedAt: CREATED },
      reflection: { metric: 92, notes: GUITAR_NOTE, feeling: "flow", rating: 5 },
    });
    expect(backup.cells[2].items).toEqual([
      { id: "a", text: "Leer cap. 6", done: true, completedAt: CREATED + 2000 },
      { id: "b", text: 'Taller "integrales", parte 2', done: false },
    ]);
    // A cleared list stays a list; a cell that never had one stays null.
    expect(backup.cells[3]).toMatchObject({ status: "empty", items: [], completedAt: null, session: null, reflection: null });
    expect(backup.cells[0]).toMatchObject({ status: "ghost", items: null, date: "2026-12-10" });
  });

  it("has the boss results by week", () => {
    expect(backup.bossResults).toEqual([
      { weekId: "2026-W49", pct: 100, tier: "victory", doneCells: 20, totalTarget: 20, resolvedAt: CREATED + 8000, seenAt: CREATED + 8500 },
      { weekId: "2026-W50", pct: 95, tier: "wounded", doneCells: 19, totalTarget: 20, resolvedAt: CREATED + 9000, seenAt: null },
    ]);
  });

  it("gives every record of a kind the same keys, whatever it has", () => {
    const sameKeys = (records: object[]) => new Set(records.map((r) => Object.keys(r).join())).size === 1;
    expect(sameKeys(backup.tracks)).toBe(true);
    expect(sameKeys(backup.cells)).toBe(true);
    expect(sameKeys(backup.bossResults)).toBe(true);
    expect(Object.keys(backup.cells[0])).toEqual([
      "id", "trackId", "weekId", "dayIndex", "date", "status", "completedAt", "items", "session", "reflection",
    ]);
  });

  it("never carries the user's id, nor a column it doesn't know", () => {
    const leaky: ExportRows = {
      tracks: rows.tracks.map((r) => ({ ...r, email: "demo@example.test", access_token: "secret-token" })),
      cells: rows.cells.map((r) => ({ ...r, refresh_token: "secret-refresh" })),
      bossResults: rows.bossResults.map((r) => ({ ...r, session: { access_token: "secret-token" } })),
    };
    const text = serializeBackup(backupOf(leaky));
    expect(text).not.toContain(USER_ID);
    expect(text).not.toMatch(/user_id|userId|email|token|secret|example\.test/i);
    expect(serializeBackup(backupOf(leaky))).toBe(serializeBackup(backup));
  });

  it("reads the list of a row that still has it in the legacy `tasks` column", () => {
    const legacy = { ...rows.cells[5], items: null, tasks: [{ id: "old", text: "Tarea antigua", done: true }] };
    const [cell] = backupOf({ tracks: [], bossResults: [], cells: [legacy] }).cells;
    expect(cell.items).toEqual([{ id: "old", text: "Tarea antigua", done: true }]);
    expect(cell).not.toHaveProperty("tasks");
  });

  it("is the same file whatever order the rows were read in", () => {
    const reversed: ExportRows = {
      tracks: [...rows.tracks].reverse(),
      cells: [...rows.cells].reverse(),
      bossResults: [...rows.bossResults].reverse(),
    };
    expect(serializeBackup(backupOf(reversed))).toBe(serializeBackup(backup));
  });

  it("of a user with nothing yet is still a complete file", () => {
    expect(backupOf({ tracks: [], cells: [], bossResults: [] })).toEqual({
      app: "GridMind",
      version: 1,
      exportedAt: "2026-12-20T04:30:00.000Z",
      tracks: [],
      cells: [],
      bossResults: [],
    });
  });
});

describe("serializeBackup", () => {
  const text = serializeBackup(backupOf(rows));

  it("is indented JSON that reads back as the same backup", () => {
    expect(JSON.parse(text)).toEqual(backupOf(rows));
    expect(text.startsWith('{\n  "app": "GridMind",\n  "version": 1,\n  "exportedAt": "2026-12-20T04:30:00.000Z",\n  "tracks": [\n    {\n      "id": "guitar",')).toBe(true);
    expect(text.endsWith("\n}\n")).toBe(true);
  });

  it("keeps accents and emoji as they are", () => {
    expect(text).toContain("Mañana: +5 BPM");
    expect(text).toContain('"icon": "🎸"');
  });
});

describe("cellDateKey", () => {
  it("is the calendar date of a day of an ISO week", () => {
    expect(cellDateKey("2026-W51", 0)).toBe("2026-12-14");
    expect(cellDateKey("2026-W51", 5)).toBe("2026-12-19");
    expect(cellDateKey("2026-W51", 6)).toBe("2026-12-20");
  });

  it("follows the week across New Year", () => {
    expect(cellDateKey("2026-W01", 0)).toBe("2025-12-29");
    expect(cellDateKey("2026-W53", 3)).toBe("2026-12-31");
    expect(cellDateKey("2026-W53", 4)).toBe("2027-01-01");
  });

  it("is null for a week or a day that isn't one", () => {
    expect(cellDateKey("2026-51", 0)).toBeNull();
    expect(cellDateKey("2026-W00", 0)).toBeNull();
    expect(cellDateKey("2026-W51", 7)).toBeNull();
    expect(cellDateKey("2026-W51", 1.5)).toBeNull();
    expect(cellDateKey(undefined as unknown as string, 0)).toBeNull();
  });
});

describe("backupFileName", () => {
  it("carries the date it is given", () => {
    expect(backupFileName("2026-12-19")).toBe("gridmind-backup-2026-12-19.json");
  });
});
