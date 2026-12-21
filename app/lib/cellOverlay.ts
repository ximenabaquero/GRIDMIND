import type { Cell } from "./types";

// Hooks that keep their own copy of some cells (the streak history, the calendar
// month) read it once and then follow gridStore.cells instead of querying again
// after every save: every load and save of a cell goes through that store.

/** Cells of `next` that are new or changed since `prev`. gridStore replaces a
 *  cell's object whenever it loads or saves it, so a different object means
 *  newer data. Cells that are gone (the grid moved to another week) are not
 *  changes: they still exist in the database. */
export function changedCells(
  prev: Readonly<Record<string, Cell>>,
  next: Readonly<Record<string, Cell>>
): Cell[] {
  if (prev === next) return [];
  const changed: Cell[] = [];
  for (const id in next) {
    if (next[id] !== prev[id]) changed.push(next[id]);
  }
  return changed;
}

/** Latest-wins merge of `cells` into `base`, by cell id: each cell is stored as
 *  `pick(cell)`, or removed when `pick` returns null. Returns `base` itself when
 *  no entry changes (entries compared with `same`), so a React state holding it
 *  doesn't re-render for nothing. */
export function overlayCells<C extends { id: string }, T>(
  base: Readonly<Record<string, T>>,
  cells: Iterable<C>,
  pick: (cell: C) => T | null,
  same: (a: T, b: T) => boolean = Object.is
): Readonly<Record<string, T>> {
  let next: Record<string, T> | null = null;
  for (const cell of cells) {
    const value = pick(cell);
    const current = (next ?? base)[cell.id];
    if (value === null) {
      if (current === undefined) continue;
      next ??= { ...base };
      delete next[cell.id];
    } else {
      if (current !== undefined && same(current, value)) continue;
      next ??= { ...base };
      next[cell.id] = value;
    }
  }
  return next ?? base;
}
