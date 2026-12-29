import { MAX_FILES_PER_TASK, TOO_MANY_ERROR, checkFile, filesOf, withFile, withoutFile } from "@/app/lib/taskFiles";
import type { Cell, Item, TaskFile } from "@/app/lib/types";
import { getNewestCell, getUnsavedCells, useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";
import { TaskFilesError, UPLOAD_ERROR, requestDelete, requestOpen, requestUpload, sendToStorage } from "./requestTaskFiles";
import { endUpload, startUpload, uploadKey, uploadsOf } from "./uploads";

// What can be done with the files of a task. Each resolves to whether it was done and never
// rejects: a failure is told with a toast.
//
// The file is in the S3 bucket and the task only points at it, and nothing makes the two
// one step. So the order is always the one that, if it stops halfway, leaves a file nobody
// points at (a few bytes that cost almost nothing) and never a task that points at a file
// that isn't there.

const SAVE_ERROR = "El archivo se subió, pero no se pudo guardar en la tarea. Inténtalo de nuevo.";
const TASK_GONE_ERROR = "Esa tarea ya no está en ese día: el archivo no se adjuntó.";
const REMOVE_ERROR = "No se pudo quitar el archivo de la tarea. Inténtalo de nuevo.";
const OPEN_ERROR = "No se pudo abrir el archivo. Inténtalo de nuevo.";
const downloadedWords = (name: string) => `No se pudo abrir otra pestaña: «${name}» se está descargando.`;

const wordsOf = (err: unknown, fallback: string) => (err instanceof TaskFilesError ? err.message : fallback);

/** Deletes a file from the bucket, quietly: there is nothing the user could do about a leftover. */
function discard(key: string): void {
  void requestDelete(key).catch((err: unknown) => {
    console.error("[taskFiles] A file stayed in the bucket:", err instanceof Error ? err.message : err);
  });
}

/** Uploads `picked` and attaches it to the task `item` of the day `cell`. */
export async function attachFile(cell: Cell, item: Item, picked: File): Promise<boolean> {
  const task = uploadKey(cell.id, item.id);
  // With the ones on their way: another box of the same task may have started them.
  const count = filesOf(item).length + uploadsOf(task).length;
  const problem = checkFile(picked) ?? (count >= MAX_FILES_PER_TASK ? TOO_MANY_ERROR : null);
  if (problem) {
    toast.error(problem);
    return false;
  }
  startUpload(task, picked.name);
  try {
    return await upload(cell, item, picked);
  } finally {
    endUpload(task, picked.name);
  }
}

/** The day of `cell` as it is now: the one the app has, or the stored one once the grid has
 *  moved to another week. Null when there is no such day. */
export async function dayNow(cell: Cell): Promise<Cell | null> {
  const known = getNewestCell(cell.id);
  if (known) return known;
  // Only brought in when it is needed: the box of a task doesn't read the database by itself.
  const { readStoredCells } = await import("@/app/features/scanner/storedCells");
  const rows = await readStoredCells([cell.weekId]);
  // A change of that day made while it was being read isn't in the rows, and the store shows
  // none of a day it hasn't loaded until it is stored (the calendar's day window saves such
  // days). Whoever writes the day from these rows would undo it: it is laid over them.
  const changed = getUnsavedCells([...rows.values()], new Set([cell.weekId])).find((day) => day.id === cell.id);
  return changed ?? rows.get(cell.id) ?? null;
}

async function upload(cell: Cell, item: Item, picked: File): Promise<boolean> {
  let file: TaskFile;
  try {
    const ticket = await requestUpload(picked.name, picked.size);
    await sendToStorage(ticket, picked);
    file = ticket.file;
  } catch (err) {
    toast.error(wordsOf(err, UPLOAD_ERROR));
    return false;
  }

  // The upload took its time, and a save stores the WHOLE list of the day: the day is taken
  // as it is now, never as it was when the file was picked.
  let day: Cell | null;
  try {
    day = await dayNow(cell);
  } catch (err) {
    console.error("[taskFiles] The day couldn't be read to save its file:", err);
    // Nothing points at it yet.
    discard(file.key);
    toast.error(SAVE_ERROR);
    return false;
  }
  const task = day?.items?.find((other) => other.id === item.id);
  if (day && task && filesOf(task).length < MAX_FILES_PER_TASK) {
    try {
      const saved = await useGridStore.getState().editTasks(day, (items) => withFile(items, item.id, file));
      if (saved.items?.some((other) => other.id === item.id && filesOf(other).some((kept) => kept.id === file.id))) return true;
    } catch (err) {
      // The write may have been stored and only its answer lost: the file stays in the bucket.
      console.error("[taskFiles] The task wasn't saved with its file:", err);
      toast.error(SAVE_ERROR);
      return false;
    }
  }
  // The task left that day while the file was on its way (deleted, or moved to another day),
  // or it has all its files by now. A task that was moved may have taken this file with it.
  discardFiles([file]);
  toast.error(task ? TOO_MANY_ERROR : TASK_GONE_ERROR);
  return false;
}

/** Opens `file` in a new tab, or downloads it when the browser can't show it. */
export async function openFile(file: TaskFile): Promise<boolean> {
  // Opened now, inside the click: a browser blocks a tab opened later, when the link arrives.
  const tab = window.open("about:blank", "_blank");
  if (tab) {
    try {
      // Something to read while the link arrives, instead of a blank page.
      tab.document.title = file.name;
      tab.document.body.textContent = `Abriendo «${file.name}»…`;
    } catch {
      // A tab that can't be written in opens the file all the same.
    }
    // The page of the file must not reach back into the app.
    tab.opener = null;
  }
  try {
    // Without a tab (the app installed on a phone may have none to give) the file is
    // downloaded instead: a download leaves the app where it is. (A bucket at R2 can't be
    // asked to: there, a file the browser shows takes this tab, and Back returns to the app.)
    const url = await requestOpen(file, !tab);
    if (!tab) {
      window.location.assign(url);
      toast.success(downloadedWords(file.name));
      return true;
    }
    if (tab.closed) return false;
    tab.location.replace(url);
    return true;
  } catch (err) {
    tab?.close();
    toast.error(wordsOf(err, OPEN_ERROR));
    return false;
  }
}

/** Takes `file` out of the task `item` and deletes it from the bucket. */
export async function removeFile(cell: Cell, item: Item, file: TaskFile): Promise<boolean> {
  try {
    await useGridStore.getState().editTasks(cell, (items) => withoutFile(items, item.id, file.id));
  } catch (err) {
    console.error("[taskFiles] The task wasn't saved without its file:", err);
    toast.error(REMOVE_ERROR);
    return false;
  }
  discardFiles([file]);
  return true;
}

/** Whether `item` can't be deleted yet because it has files, which it says with a toast: a
 *  document isn't lost to one tap on the wrong button. Its files are taken out first, one by
 *  one, and each of those asks. */
export function keepsFiles(item: Item | undefined): boolean {
  const count = item ? filesOf(item).length : 0;
  if (!item || count === 0) return false;
  toast.error(
    count === 1
      ? `«${item.text}» tiene 1 archivo. Quítalo antes de borrar la tarea.`
      : `«${item.text}» tiene ${count} archivos. Quítalos antes de borrar la tarea.`
  );
  return true;
}

/** Deletes files from the bucket, except one that another task on screen still points at
 *  (a move that stopped halfway leaves the task, and its files, in two days). */
function discardFiles(files: readonly TaskFile[]): void {
  const used = new Set<string>();
  for (const cell of Object.values(useGridStore.getState().cells)) {
    for (const item of cell.items ?? []) for (const file of filesOf(item)) used.add(file.key);
  }
  for (const file of files) if (!used.has(file.key)) discard(file.key);
}
