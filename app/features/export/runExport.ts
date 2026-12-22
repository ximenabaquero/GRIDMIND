import { getTodayLocal } from "@/app/lib/today";
import { activityFileName, buildActivityCsv } from "./activityCsv";
import { backupFileName, buildBackup, serializeBackup } from "./backupJson";
import { downloadFile } from "./downloadFile";
import { toExportData } from "./exportData";
import { getExportRows } from "./exportQueries";

/** json: the full backup · csv: the activity sheet. */
export type ExportKind = "json" | "csv";

/** Reads the user's data and downloads it as a file named after today's LOCAL date.
 *  Everything is read and built before the download starts, so a failed read rejects
 *  and leaves no file behind. Resolves to the name of the file. */
export async function runExport(kind: ExportKind): Promise<string> {
  const data = toExportData(await getExportRows({ withBossResults: kind === "json" }));
  const now = new Date();
  const { dateKey } = getTodayLocal(now);
  if (kind === "json") {
    const fileName = backupFileName(dateKey);
    downloadFile(fileName, serializeBackup(buildBackup(data, now)), "application/json");
    return fileName;
  }
  const fileName = activityFileName(dateKey);
  downloadFile(fileName, buildActivityCsv(data), "text/csv;charset=utf-8");
  return fileName;
}
