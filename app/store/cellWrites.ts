import type { Cell } from "@/app/lib/types";

// The writes of each cell, one at a time and in order. No Supabase and no Zustand here:
// gridStore says how to send each write and where to show the cell.
//
// A checklist is stored whole, so two saves at once could finish in the wrong order and
// lose a task. Here every change shows at once, only one write per cell is in flight, and
// of the lists that wait behind it only the newest is sent (it includes the others). An
// answer never hides a change made after it was sent. When a write fails the cell goes
// back to the last stored version, plus the changes still to be sent.

/** One change of a cell. */
export interface CellWrite {
  /** What the write stores whole: a newer write of the same makes a waiting one
   *  unnecessary, and a failed one too. Left out: it is always sent. */
  whole?: "tasks" | "reflection";
  /** The cell with the change. Runs again on every stored version, so it must not depend
   *  on anything else that changes. */
  apply: (cell: Cell) => Cell;
  /** Stores it. Gets the stored cell with the change applied; returns the row as stored. */
  send: (cell: Cell) => Promise<Cell>;
}

/** A change that couldn't be stored and was taken back. */
export class CellNotSavedError extends Error {
  constructor(
    cause: unknown,
    /** The cell as it was on screen, with the lost changes. */
    readonly shown: Cell,
    /** The cell it went back to. */
    readonly stored: Cell
  ) {
    super(cause instanceof Error ? cause.message : "The cell couldn't be saved", { cause });
    this.name = "CellNotSavedError";
  }
}

interface Caller {
  resolve: (cell: Cell) => void;
  reject: (error: CellNotSavedError) => void;
}

interface Entry {
  /** The last version known to be stored. */
  stored: Cell;
  /** False while `stored` only stands for a cell nobody has read: it isn't shown. */
  known: boolean;
  /** The first one is in flight, the rest wait. */
  writes: (CellWrite & { callers: Caller[] })[];
  /** Resolves when there are none left. */
  finished: Promise<void>;
}

/** `show` gets a cell every time it changes (null: its content isn't known yet) and
 *  whether it still has something to store. */
export function createCellWrites(show: (id: string, cell: Cell | null, saving: boolean) => void) {
  const entries = new Map<string, Entry>();

  const withChanges = (entry: Entry) => entry.writes.reduce((cell, write) => write.apply(cell), entry.stored);
  const refresh = (id: string, entry: Entry) =>
    show(id, entry.known ? withChanges(entry) : null, entry.writes.length > 0);

  const run = async (id: string, entry: Entry) => {
    while (entry.writes.length > 0) {
      const write = entry.writes[0];
      try {
        const row = await write.send(write.apply(entry.stored));
        entry.stored = row;
        entry.known = true;
        entry.writes.shift();
        refresh(id, entry);
        for (const caller of write.callers) caller.resolve(row);
      } catch (cause) {
        const error = new CellNotSavedError(cause, withChanges(entry), entry.stored);
        entry.writes.shift();
        const newer = write.whole && entry.writes.find((w) => w.whole === write.whole);
        if (newer) {
          // It says the same and more: how it ends decides for both.
          newer.callers.unshift(...write.callers);
          continue;
        }
        refresh(id, entry);
        // The newest first: a caller that undoes its own copy step by step (DayModal) ends
        // with the oldest one, which is the stored one.
        for (const caller of write.callers.reverse()) caller.reject(error);
      }
    }
    entries.delete(id);
  };

  return {
    /** Shows `write` at once and stores it after the ones before it. `base` is the cell as
     *  stored, for the first write of a run; `known` false if it is only a guess. Resolves
     *  with the stored row; rejects with a CellNotSavedError once the change is undone. */
    save(base: Cell, write: CellWrite, known = true): Promise<Cell> {
      return new Promise((resolve, reject) => {
        const running = entries.get(base.id);
        const entry: Entry = running ?? { stored: base, known, writes: [], finished: Promise.resolve() };
        const replaced = write.whole ? entry.writes.findIndex((w, i) => i > 0 && w.whole === write.whole) : -1;
        const callers = replaced > 0 ? entry.writes.splice(replaced, 1)[0].callers : [];
        entry.writes.push({ ...write, callers: [...callers, { resolve, reject }] });
        entries.set(base.id, entry);
        refresh(base.id, entry);
        if (!running) entry.finished = run(base.id, entry);
      });
    },

    /** Resolves once the changes now on their way are stored or undone: for whoever is
     *  about to read the rows and write them back. */
    async settled(): Promise<void> {
      await Promise.all([...entries.values()].map((entry) => entry.finished));
    },

    /** The cell with the changes on their way, if it has any. */
    unsaved(id: string): Cell | undefined {
      const entry = entries.get(id);
      return entry?.known ? withChanges(entry) : undefined;
    },

    /** The cells of `weekIds` with changes on their way, over the `rows` of those weeks just
     *  read: they may have been read before the changes were stored. */
    overRows(rows: readonly Cell[], weekIds: ReadonlySet<string>): Cell[] {
      const changed: Cell[] = [];
      for (const [id, entry] of entries) {
        if (!weekIds.has(entry.stored.weekId)) continue;
        if (!entry.known) {
          // Now its content is known: without a row, it was an empty day.
          entry.stored = rows.find((row) => row.id === id) ?? entry.stored;
          entry.known = true;
        }
        changed.push(withChanges(entry));
      }
      return changed;
    },
  };
}
