import type { Cell } from "@/app/lib/types";
import { cleanTaskText } from "./scannedTasks";

// Telling which detected tasks a day already has: scanning the same sheet again
// must not add them twice. Only texts are compared, never whether they are done.

/** Grave, acute and circumflex accents, and the diaeresis. Not the tilde of "ñ"
 *  (U+0303) nor the cedilla of "ç": those make another letter. */
const ACCENTS = /[\u0300\u0301\u0302\u0308]/g;

/** A task's text as it is compared: without its differences of case, accents and
 *  spacing. "Año" stays apart from "ano". */
export function normalizeTaskText(text: string): string {
  return cleanTaskText(text)
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(ACCENTS, "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
}

/** The compared texts of the tasks of each stored cell, by cell id. A cell that
 *  isn't here has no tasks, or its week wasn't read. */
export type StoredTasks = ReadonlyMap<string, ReadonlySet<string>>;

export function indexStoredTasks(cells: Iterable<Cell>): StoredTasks {
  const byCell = new Map<string, Set<string>>();
  for (const cell of cells) {
    const texts = new Set((cell.items ?? []).map((item) => normalizeTaskText(item.text)).filter(Boolean));
    if (texts.size > 0) byCell.set(cell.id, texts);
  }
  return byCell;
}

/** True when that cell already has a task that reads the same. */
export function hasStoredTask(stored: StoredTasks, cellId: string, text: string): boolean {
  const compared = normalizeTaskText(text);
  return compared !== "" && (stored.get(cellId)?.has(compared) ?? false);
}
