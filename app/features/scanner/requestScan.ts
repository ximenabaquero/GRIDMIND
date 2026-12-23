import { DAY_NAMES } from "@/app/features/calendar/dateLabels";
import { getTodayLocal } from "@/app/lib/today";
import type { CompressedImage } from "./compressImage";
import { postForTasks } from "./postForTasks";
import type { RequestTexts } from "./postForTasks";
import type { ScanPayload, ScanTrack } from "./scanPayload";
import type { ScannedTask } from "./scannedTasks";

const TEXTS: RequestTexts = {
  label: "requestScan",
  network: "No se pudo enviar la foto. Revisa tu conexión e inténtalo de nuevo.",
  timeout: "La lectura está tardando demasiado. Revisa tu conexión e inténtalo de nuevo.",
  tooLarge: "La imagen es demasiado grande. Prueba con una más pequeña.",
  unknown: "No se pudo leer la nota. Inténtalo de nuevo.",
};

/** Sends the picture to app/api/scan-tasks and returns the tasks found in it.
 *  Rejects with a ScanError, or with the abort when `signal` is aborted. */
export function requestScan(image: CompressedImage, tracks: ScanTrack[], signal: AbortSignal): Promise<ScannedTask[]> {
  return postForTasks(
    "/api/scan-tasks",
    (): ScanPayload => {
      const today = getTodayLocal();
      return {
        imageBase64: image.base64,
        mimeType: image.mimeType,
        tracks,
        todayLocal: today.dateKey,
        weekdayLocal: DAY_NAMES[today.dayIndex],
      };
    },
    signal,
    TEXTS
  );
}
