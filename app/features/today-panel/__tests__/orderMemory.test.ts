import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Item, Track } from "@/app/lib/types";
import { MAX_ORDER_TASKS } from "@/app/features/today-panel/orderDay/orderPayload";
import type { OrderDayResult, OrderTask } from "@/app/features/today-panel/orderDay/orderPayload";

// The only thing that is billed: no test may reach the real one.
const mocks = vi.hoisted(() => {
  class OrderDayError extends Error {
    name = "OrderDayError";
  }
  return { OrderDayError, requestOrderDay: vi.fn() };
});
vi.mock("@/app/features/today-panel/orderDay/requestOrderDay", () => ({
  OrderDayError: mocks.OrderDayError,
  requestOrderDay: mocks.requestOrderDay,
}));

const { askForOrder, closeOrder, useOrderMemory } = await import("@/app/features/today-panel/orderMemory");
const { buildOrderTasks, tasksToDo } = await import("@/app/features/today-panel/orderList");
const { gridDayOf, selectOverdueTasks, selectTodayTasks } = await import("@/app/features/today-panel/panelTasks");

const TODAY = "2026-12-19";
const track: Track = {
  id: "uni",
  name: "Universidad",
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
};
const item = (id: string, isDone = false): Item => ({ id, text: `Tarea ${id}`, done: isDone });
function cell(dateKey: string, items: Item[]): Cell {
  const { weekId, dayIndex } = gridDayOf(dateKey);
  return { id: `uni_${weekId}_${dayIndex}`, trackId: "uni", weekId, dayIndex, status: "in-progress", items };
}
const toDoOf = (cells: Cell[], todayKey = TODAY) =>
  tasksToDo(selectTodayTasks(cells, [track], todayKey), selectOverdueTasks(cells, [track], todayKey));

/** An answer that orders what was sent, last first. */
const reversed = (tasks: readonly OrderTask[]): OrderDayResult => ({
  ordered: [...tasks].reverse().map((task) => ({ id: task.id, reason: "Porque sí." })),
  tip: "Empieza por lo corto.",
});

const cells = [cell(TODAY, [item("a"), item("b")]), cell("2026-12-18", [item("late")])];

describe("askForOrder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requestOrderDay.mockImplementation(async (tasks: readonly OrderTask[]) => reversed(tasks));
    useOrderMemory.setState({ saved: null, view: null, asking: false, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("the first time it asks once, and keeps the order with what was sent and its day", async () => {
    expect(await askForOrder(TODAY, toDoOf(cells))).toEqual({ kind: "ordered" });

    expect(mocks.requestOrderDay).toHaveBeenCalledTimes(1);
    const [sent] = mocks.requestOrderDay.mock.calls[0];
    expect(sent.map((task: OrderTask) => task.text)).toEqual(["Tarea a", "Tarea b", "Tarea late"]);
    expect(useOrderMemory.getState()).toEqual({
      saved: { todayKey: TODAY, sent, result: reversed(sent), capped: false },
      view: "new",
      asking: false,
      error: null,
    });
  });

  it("the same tasks again cost nothing: the saved order is shown, also after going back to the lists", async () => {
    await askForOrder(TODAY, toDoOf(cells));
    const { saved } = useOrderMemory.getState();

    closeOrder();
    expect(useOrderMemory.getState()).toMatchObject({ saved, view: null });

    const asked = askForOrder(TODAY, toDoOf(cells));
    // Nothing is sent, so it never looks busy.
    expect(useOrderMemory.getState().asking).toBe(false);
    expect(await asked).toEqual({ kind: "reused" });
    expect(useOrderMemory.getState()).toMatchObject({ saved, view: "saved", asking: false });

    // Neither does it after a task is checked and another deleted.
    closeOrder();
    const less = [cell(TODAY, [item("a", true), item("b")]), cell("2026-12-18", [])];
    expect(await askForOrder(TODAY, toDoOf(less))).toEqual({ kind: "reused" });
    expect(useOrderMemory.getState()).toMatchObject({ saved, view: "saved" });
    expect(mocks.requestOrderDay).toHaveBeenCalledTimes(1);
  });

  it("is shown at once when it is reused: before the first await", () => {
    const sent = buildOrderTasks(toDoOf(cells));
    useOrderMemory.setState({ saved: { todayKey: TODAY, sent, result: reversed(sent), capped: false } });

    void askForOrder(TODAY, toDoOf(cells));
    expect(useOrderMemory.getState().view).toBe("saved");
    expect(mocks.requestOrderDay).not.toHaveBeenCalled();
  });

  it("a new task asks again, once, and the new order replaces the saved one", async () => {
    await askForOrder(TODAY, toDoOf(cells));
    closeOrder();

    const more = [cell(TODAY, [item("a"), item("b"), item("new")]), cells[1]];
    expect(await askForOrder(TODAY, toDoOf(more))).toEqual({ kind: "ordered" });
    expect(mocks.requestOrderDay).toHaveBeenCalledTimes(2);
    const { saved, view } = useOrderMemory.getState();
    expect(view).toBe("new");
    expect(saved?.sent.map((task) => task.text)).toEqual(["Tarea a", "Tarea b", "Tarea new", "Tarea late"]);
    expect(saved?.result.ordered).toHaveLength(4);
  });

  it("an order of yesterday doesn't serve today", async () => {
    await askForOrder("2026-12-18", toDoOf(cells, "2026-12-18"));
    closeOrder();
    expect(await askForOrder(TODAY, toDoOf(cells))).toEqual({ kind: "ordered" });
    expect(mocks.requestOrderDay).toHaveBeenCalledTimes(2);
    expect(useOrderMemory.getState().saved?.todayKey).toBe(TODAY);
  });

  it("a failure saves nothing and says why; the next click asks again", async () => {
    mocks.requestOrderDay.mockRejectedValueOnce(new mocks.OrderDayError("Falta la clave de Anthropic."));
    expect(await askForOrder(TODAY, toDoOf(cells))).toEqual({ kind: "error", message: "Falta la clave de Anthropic." });
    expect(useOrderMemory.getState()).toEqual({ saved: null, view: null, asking: false, error: "Falta la clave de Anthropic." });

    // Something unexpected: a message of our own, never the raw error.
    mocks.requestOrderDay.mockRejectedValueOnce(new TypeError("x is not a function"));
    expect(await askForOrder(TODAY, toDoOf(cells))).toEqual({
      kind: "error",
      message: "No se pudo ordenar el día. Inténtalo de nuevo.",
    });
    expect(useOrderMemory.getState()).toMatchObject({ saved: null, view: null, asking: false });

    // The notice is gone as soon as it is asked for again.
    const again = askForOrder(TODAY, toDoOf(cells));
    expect(useOrderMemory.getState()).toMatchObject({ asking: true, error: null });
    expect(await again).toEqual({ kind: "ordered" });
    expect(useOrderMemory.getState().error).toBeNull();
    expect(mocks.requestOrderDay).toHaveBeenCalledTimes(3);
  });

  it("a failure leaves the order saved before as it was", async () => {
    await askForOrder(TODAY, toDoOf(cells));
    closeOrder();
    const before = useOrderMemory.getState();

    mocks.requestOrderDay.mockRejectedValueOnce(new mocks.OrderDayError("Sin conexión."));
    const more = [cell(TODAY, [item("a"), item("b"), item("new")]), cells[1]];
    expect(await askForOrder(TODAY, toDoOf(more))).toEqual({ kind: "error", message: "Sin conexión." });
    expect(useOrderMemory.getState()).toEqual({ ...before, error: "Sin conexión." });

    // The new task is deleted: the old order answers again, for free, and the notice goes.
    expect(await askForOrder(TODAY, toDoOf(cells))).toEqual({ kind: "reused" });
    expect(useOrderMemory.getState()).toEqual({ ...before, view: "saved" });
    expect(mocks.requestOrderDay).toHaveBeenCalledTimes(2);
  });

  it("while one is on its way a second click sends nothing, whoever makes it", async () => {
    let answer: (result: OrderDayResult) => void = () => {};
    mocks.requestOrderDay.mockImplementationOnce(() => new Promise<OrderDayResult>((resolve) => (answer = resolve)));

    const first = askForOrder(TODAY, toDoOf(cells));
    expect(useOrderMemory.getState()).toMatchObject({ asking: true, view: null });

    // The panel went away and came back, or the button was pressed twice: same thing.
    expect(await askForOrder(TODAY, toDoOf(cells))).toEqual({ kind: "busy" });
    const more = [cell(TODAY, [item("a"), item("b"), item("new")]), cells[1]];
    expect(await askForOrder(TODAY, toDoOf(more))).toEqual({ kind: "busy" });
    expect(mocks.requestOrderDay).toHaveBeenCalledTimes(1);
    expect(useOrderMemory.getState()).toMatchObject({ asking: true, saved: null });

    const sent = buildOrderTasks(toDoOf(cells));
    answer(reversed(sent));
    expect(await first).toEqual({ kind: "ordered" });
    expect(useOrderMemory.getState()).toEqual({
      saved: { todayKey: TODAY, sent, result: reversed(sent), capped: false },
      view: "new",
      asking: false,
      error: null,
    });
  });

  it("keeps an answer that arrives with nobody waiting for it: it was paid for", async () => {
    // Nothing here knows whether a panel is on screen: the answer is saved all the same,
    // and the same tasks are free from then on.
    await askForOrder(TODAY, toDoOf(cells));
    closeOrder();
    expect(await askForOrder(TODAY, toDoOf(cells))).toEqual({ kind: "reused" });
    expect(mocks.requestOrderDay).toHaveBeenCalledTimes(1);
    expect(mocks.requestOrderDay.mock.calls[0]).toHaveLength(1);
  });

  it("can ask again after a failure: it doesn't stay busy", async () => {
    mocks.requestOrderDay.mockRejectedValueOnce(new mocks.OrderDayError("Sin conexión."));
    await askForOrder(TODAY, toDoOf(cells));
    expect(useOrderMemory.getState().asking).toBe(false);
    expect(await askForOrder(TODAY, toDoOf(cells))).toEqual({ kind: "ordered" });
  });

  it("notes when there were more tasks than one request orders", async () => {
    const many = [cell(TODAY, Array.from({ length: MAX_ORDER_TASKS + 1 }, (_, i) => item(`t${i}`)))];
    await askForOrder(TODAY, toDoOf(many));
    const { saved } = useOrderMemory.getState();
    expect(saved?.sent).toHaveLength(MAX_ORDER_TASKS);
    expect(saved?.capped).toBe(true);
  });
});
