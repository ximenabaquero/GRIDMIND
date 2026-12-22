import { MAX_ORDER_TASKS } from "./orderDay/orderPayload";
import type { OrderDayResult, OrderTask } from "./orderDay/orderPayload";
import { taskKey } from "./panelTasks";
import type { PanelTask } from "./panelTasks";

// "Ordéname el día": which tasks are sent to be ordered, and how the order that comes
// back is shown. Pure functions; the request itself is orderDay/requestOrderDay.ts.

/** The tasks still to do, as the panel lists them: today's unchecked ones first, then
 *  the pending ones of the days before (selectOverdueTasks: the newest day first). */
export function tasksToDo(today: readonly PanelTask[], overdue: readonly PanelTask[]): PanelTask[] {
  return [...today, ...overdue].filter((task) => !task.item.done);
}

/** What is sent: the first MAX_ORDER_TASKS of them, and of each one only its text, the
 *  name of its track and whether it is late. `id` is the task's key in the panel, which
 *  the server returns as it came. No dates, notes or checked tasks. */
export function buildOrderTasks(toDo: readonly PanelTask[]): OrderTask[] {
  return toDo.slice(0, MAX_ORDER_TASKS).map((task) => ({
    id: taskKey(task.cell.id, task.item.id),
    text: task.item.text,
    track: task.track.name,
    overdue: task.daysAgo > 0,
  }));
}

/** A suggested order, over the tasks that are still to do. */
export interface OrderedTasks {
  /** In the suggested order. `reason` may be empty. */
  ordered: { task: PanelTask; reason: string }[];
  /** Still to do and without a place in the order: the answer left them out, they were
   *  over the limit, or they are newer than it. As the panel lists them. */
  rest: PanelTask[];
}

/** Lays an order over the tasks to do now. A task that was checked, deleted or moved
 *  since it was ordered is no longer among them (a move gives it another key), so it
 *  drops out without asking again. */
export function applyOrder(result: OrderDayResult, toDo: readonly PanelTask[]): OrderedTasks {
  const byKey = new Map(toDo.map((task) => [taskKey(task.cell.id, task.item.id), task]));
  const ordered = result.ordered.flatMap(({ id, reason }) => {
    const task = byKey.get(id);
    return task ? [{ task, reason }] : [];
  });
  const placed = new Set(ordered.map(({ task }) => task));
  return { ordered, rest: toDo.filter((task) => !placed.has(task)) };
}

/** The last order that arrived well, kept for as long as the page is open (see
 *  orderMemory.ts): asking for it again would be paying for it again. */
export interface SavedOrder {
  /** The day it was asked on, "YYYY-MM-DD": an order is only of its day. */
  todayKey: string;
  /** What was sent to be ordered. */
  sent: readonly OrderTask[];
  result: OrderDayResult;
  /** There were more tasks to do than one request orders. */
  capped: boolean;
}

/** Whether `saved` answers what would be asked now, so nothing has to be sent again:
 *  it is of today, every task of `tasks` (what buildOrderTasks would send now) was
 *  sent then, by the same key and with the same text, track and lateness, and the order
 *  still places at least one of them.
 *
 *  So checking, deleting or taking away tasks never asks again: what is left was all
 *  ordered already. A new task, a renamed one, one taken to today (another key, and no
 *  longer late) or one that didn't fit in the request then does: it was never ordered.
 *  Neither does an order serve once every task it placed is gone. */
export function canReuseOrder(saved: SavedOrder | null, todayKey: string, tasks: readonly OrderTask[]): boolean {
  if (!saved || saved.todayKey !== todayKey) return false;
  const sent = new Map(saved.sent.map((task) => [task.id, task]));
  const allSent = tasks.every((task) => {
    const then = sent.get(task.id);
    return then !== undefined && then.text === task.text && then.track === task.track && then.overdue === task.overdue;
  });
  if (!allSent) return false;
  const placed = new Set(saved.result.ordered.map((entry) => entry.id));
  return tasks.some((task) => placed.has(task.id));
}
