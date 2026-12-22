import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CSV_BOM } from "@/app/features/export/activityCsv";
import { downloadFile } from "@/app/features/export/downloadFile";
import { getExportRows } from "@/app/features/export/exportQueries";
import { runExport } from "@/app/features/export/runExport";
import { rows } from "./fixtures";

vi.mock("@/app/features/export/exportQueries", () => ({ getExportRows: vi.fn() }));
vi.mock("@/app/features/export/downloadFile", () => ({ downloadFile: vi.fn() }));

describe("runExport", () => {
  beforeEach(() => {
    // 23:30 on Saturday 19 in Bogotá: already Sunday 20 in UTC.
    vi.useFakeTimers({ now: new Date("2026-12-19T23:30:00-05:00"), toFake: ["Date"] });
    vi.mocked(getExportRows).mockResolvedValue(rows);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("downloads the backup as JSON, named after the user's local date", async () => {
    await expect(runExport("json")).resolves.toBe("gridmind-backup-2026-12-19.json");
    expect(getExportRows).toHaveBeenCalledWith({ withBossResults: true });
    expect(downloadFile).toHaveBeenCalledTimes(1);
    const [fileName, content, mimeType] = vi.mocked(downloadFile).mock.calls[0];
    expect(fileName).toBe("gridmind-backup-2026-12-19.json");
    expect(mimeType).toBe("application/json");
    const backup = JSON.parse(content);
    expect(backup).toMatchObject({ app: "GridMind", version: 1, exportedAt: "2026-12-20T04:30:00.000Z" });
    expect([backup.tracks.length, backup.cells.length, backup.bossResults.length]).toEqual([3, 7, 2]);
  });

  it("downloads the activity as CSV, without reading the boss results", async () => {
    await expect(runExport("csv")).resolves.toBe("gridmind-actividad-2026-12-19.csv");
    expect(getExportRows).toHaveBeenCalledWith({ withBossResults: false });
    expect(downloadFile).toHaveBeenCalledTimes(1);
    const [fileName, content, mimeType] = vi.mocked(downloadFile).mock.calls[0];
    expect(fileName).toBe("gridmind-actividad-2026-12-19.csv");
    expect(mimeType).toBe("text/csv;charset=utf-8");
    expect(content.startsWith(`${CSV_BOM}Fecha,Track,Estado,Minutos,Métrica,Nota,Resumen de tareas\r\n`)).toBe(true);
    // The header and the five days with activity.
    expect(content.match(/\r\n/g)).toHaveLength(6);
  });

  it.each(["json", "csv"] as const)("downloads nothing when the %s read fails", async (kind) => {
    vi.mocked(getExportRows).mockRejectedValue(new Error("offline"));
    await expect(runExport(kind)).rejects.toThrow("offline");
    expect(downloadFile).not.toHaveBeenCalled();
  });
});
