import type { CaptureMode, CellStatus, Item } from "./types";

// ─── The "done" rule ─────────────────────────────────────────────────────────
// ONE rule decides a cell's status, wherever it changes: ActivityModal, the
// track tasks modal and the calendar's day modal, all through gridStore.
//
//  · Task-based cell WITH items: its status always comes from the items. All
//    checked → done; any unchecked, even all of them → in-progress. So a new
//    task added to a completed day reopens it, and completing a day means
//    checking them all: ActivityModal asks first ("¿Marcar las N pendientes como
//    hechas?") instead of storing "done" next to unchecked items.
//  · Task-based cell WITHOUT items (a habit such as Gym): done when the user
//    completes it. Removing the last item of a cell leaves it empty (a ghost
//    cell stays a ghost).
//  · Session-based cell: done when a session is saved. Its checklist never
//    changes its status.
//  · Unmarking a done day ("Desmarcar día") undoes any of them: see unmarkDay.
//
// Rows saved before this rule may be done with unchecked items. They keep
// their stored status (rewriting them would break past streaks) until their
// checklist changes; from then on the rule applies.

export type CellChange =
  /** The user completes the activity (ActivityModal's Done / Save). */
  | { type: "complete"; items?: Item[] }
  /** The checklist was edited (task views, the calendar's day modal). */
  | { type: "items"; items: Item[] };

/** Status of a cell from its checklist items: all done → "done", any pending →
 *  "in-progress", no items → "empty" (a "ghost" cell with no items stays "ghost"). */
export function deriveItemStatus(items: Item[], prevStatus: CellStatus): CellStatus {
  if (items.length === 0) return prevStatus === "ghost" ? "ghost" : "empty";
  return items.every((i) => i.done) ? "done" : "in-progress";
}

/** The status a cell must be stored with after `change`. For a checklist edit
 *  of a session-based cell it is null: the change doesn't decide the status,
 *  the stored one stays. */
export function nextCellStatus(
  kind: CaptureMode,
  prevStatus: CellStatus,
  change: { type: "complete"; items?: Item[] }
): CellStatus;
export function nextCellStatus(kind: CaptureMode, prevStatus: CellStatus, change: CellChange): CellStatus | null;
export function nextCellStatus(kind: CaptureMode, prevStatus: CellStatus, change: CellChange): CellStatus | null {
  if (kind === "session-based") return change.type === "complete" ? "done" : null;
  const items = change.items ?? [];
  if (change.type === "complete" && items.length === 0) return "done";
  return deriveItemStatus(items, prevStatus);
}

/** How many items are not checked yet. */
export function countPendingItems(items: readonly Item[] | undefined): number {
  return items?.filter((i) => !i.done).length ?? 0;
}

/** Checks every pending item, stamping `now` as its completedAt; checked items
 *  are kept as they are. */
export function checkAllItems(items: readonly Item[], now: number): Item[] {
  return items.map((i) => (i.done ? i : { ...i, done: true, completedAt: now }));
}

/** What a done cell is left with when the user unmarks it.
 *  · Without items: empty.
 *  · Task-based with items: in-progress, as the rule says for a list with pending
 *    items. If they are all checked they stay in the list unchecked: left checked,
 *    the rule would mark the day again on the next edit.
 *  · Session-based: empty. Its checklist never counts, so it isn't returned: there
 *    is nothing to write. */
export function unmarkDay(kind: CaptureMode, items: Item[] | undefined): { status: CellStatus; items?: Item[] } {
  if (kind === "session-based") return { status: "empty" };
  if (!items?.length) return { status: "empty", items };
  if (countPendingItems(items) > 0) return { status: "in-progress", items };
  return { status: "in-progress", items: items.map((i) => ({ ...i, done: false, completedAt: undefined })) };
}
