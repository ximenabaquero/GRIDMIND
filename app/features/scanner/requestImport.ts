import { DAY_NAMES } from "@/app/features/calendar/dateLabels";
import { getTodayLocal } from "@/app/lib/today";
import { cleanAssigneeName, cleanImportText, clipImportText } from "./importPayload";
import { postForTasks } from "./postForTasks";
import type { RequestTexts } from "./postForTasks";
import type { ScanTrack } from "./scanPayload";
import type { ScannedTask } from "./scannedTasks";

const TEXTS: RequestTexts = {
  label: "requestImport",
  network: "No se pudo enviar el texto. Revisa tu conexión e inténtalo de nuevo.",
  timeout: "La lectura está tardando demasiado. Revisa tu conexión e inténtalo de nuevo.",
  tooLarge: "El texto es demasiado largo. Envía solo una parte del documento.",
  unknown: "No se pudieron extraer las tareas. Inténtalo de nuevo.",
};

/** What the user chose in the «WORD / TEXTO» tab. */
export interface ImportRequest {
  /** The document's text, of any length: only its first MAX_IMPORT_CHARS are sent. */
  text: string;
  /** The track every task goes to, or null for «Automático». */
  defaultTrackId: string | null;
  /** Whose tasks to keep, or "" for everybody's. */
  assigneeName: string;
}

/** Sends a document's text to app/api/import-tasks and returns the tasks found
 *  in it. Rejects with a ScanError, or with the abort when `signal` is aborted. */
export function requestImport(
  { text, defaultTrackId, assigneeName }: ImportRequest,
  tracks: ScanTrack[],
  signal: AbortSignal
): Promise<ScannedTask[]> {
  return postForTasks(
    "/api/import-tasks",
    () => {
      const today = getTodayLocal();
      const name = cleanAssigneeName(assigneeName);
      return {
        text: clipImportText(cleanImportText(text)).text,
        tracks,
        todayLocal: today.dateKey,
        weekdayLocal: DAY_NAMES[today.dayIndex],
        // Left out when not chosen: the route reads their absence as "automatic" and "everybody".
        ...(defaultTrackId && { defaultTrackId }),
        ...(name && { assigneeName: name }),
      };
    },
    signal,
    TEXTS
  );
}
