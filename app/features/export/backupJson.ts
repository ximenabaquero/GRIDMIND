import type { BossResult } from "@/app/lib/types";
import type { ExportData, ExportedCell, ExportedTrack } from "./exportData";

// The full backup: gridmind-backup-YYYY-MM-DD.json. Pure (see __tests__).

/** Version of the file's format. Bump it when a key is renamed, removed or changes its meaning. */
export const BACKUP_VERSION = 1;

export interface GridMindBackup {
  app: "GridMind";
  version: typeof BACKUP_VERSION;
  /** When the file was made: ISO 8601, in UTC. */
  exportedAt: string;
  /** Every track of the user, archived ones included. */
  tracks: ExportedTrack[];
  /** Every stored day: tasks (`items`), session, and metric and notes (`reflection`). */
  cells: ExportedCell[];
  /** The weekly boss result of every finished week. */
  bossResults: BossResult[];
}

export function buildBackup(data: ExportData, exportedAt: Date): GridMindBackup {
  return {
    app: "GridMind",
    version: BACKUP_VERSION,
    exportedAt: exportedAt.toISOString(),
    tracks: data.tracks,
    cells: data.cells,
    bossResults: data.bossResults,
  };
}

/** The file's text: indented, so that it can be read and compared. */
export function serializeBackup(backup: GridMindBackup): string {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

/** `dateKey` is the user's local date, "YYYY-MM-DD" (getTodayLocal().dateKey). */
export function backupFileName(dateKey: string): string {
  return `gridmind-backup-${dateKey}.json`;
}
