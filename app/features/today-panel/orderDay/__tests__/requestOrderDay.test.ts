import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import type { OrderTask } from "@/app/features/today-panel/orderDay/orderPayload";
import { OrderDayError, requestOrderDay } from "@/app/features/today-panel/orderDay/requestOrderDay";

vi.mock("@/app/db/queries/_auth", () => ({ getAccessToken: vi.fn(), NO_SESSION_ERROR: "Sin sesión." }));

const tasks: OrderTask[] = [
  { id: "uni_2026-W51_5:a1", text: "Entregar el taller", track: "Universidad", overdue: false },
  { id: "gym_2026-W51_3:b2", text: "Rutina de pierna", track: "Gym", overdue: true },
];
const fetchMock = vi.fn<typeof fetch>();
/** A request that never gets an answer: like fetch, it only ends when its signal aborts. */
const stalled: typeof fetch = (_url, init) =>
  new Promise((_, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) reject(signal.reason);
    signal?.addEventListener("abort", () => reject(signal.reason));
  });

describe("requestOrderDay", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(getAccessToken).mockResolvedValue("user-token");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it("sends the session token and only the four fields of each task, and returns the order", async () => {
    const order = { ordered: [{ id: tasks[1].id, reason: "Está atrasada." }, { id: tasks[0].id, reason: "" }], tip: "Ánimo." };
    fetchMock.mockResolvedValue(Response.json(order));
    const withMore = tasks.map((task) => ({ ...task, cellId: "cell", note: "private" }));
    await expect(requestOrderDay(withMore)).resolves.toEqual(order);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/order-day");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer user-token");
    expect(JSON.parse(String(init?.body))).toEqual({ tasks });
  });

  it("only trusts the ids it sent, once each", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        ordered: [
          { id: tasks[0].id, reason: "Primero.\nY más" },
          { id: "other", reason: "No se envió." },
          { id: tasks[0].id, reason: "Repetida." },
        ],
        tip: 7,
      })
    );
    await expect(requestOrderDay(tasks)).resolves.toEqual({ ordered: [{ id: tasks[0].id, reason: "Primero. Y más" }] });
  });

  it("shows the server's message, and its own when the answer isn't ours", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Falta la clave de Anthropic." }, { status: 503 }));
    const failure = requestOrderDay(tasks);
    await expect(failure).rejects.toBeInstanceOf(OrderDayError);
    await expect(failure).rejects.toThrow("Falta la clave de Anthropic.");
    fetchMock.mockResolvedValueOnce(new Response("<html>FUNCTION_INVOCATION_TIMEOUT", { status: 504 }));
    await expect(requestOrderDay(tasks)).rejects.toThrow(/No se pudo ordenar el día/);
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    await expect(requestOrderDay(tasks)).rejects.toThrow(/No se pudo ordenar el día/);
    // An answer without any of the tasks is no order.
    fetchMock.mockResolvedValueOnce(Response.json({ ordered: [{ id: "other", reason: "x" }] }));
    await expect(requestOrderDay(tasks)).rejects.toThrow(/No se pudo ordenar el día/);
  });

  it("explains a missing session and a network failure", async () => {
    vi.mocked(getAccessToken).mockRejectedValueOnce(new Error(NO_SESSION_ERROR));
    await expect(requestOrderDay(tasks)).rejects.toThrow(NO_SESSION_ERROR);
    vi.mocked(getAccessToken).mockRejectedValueOnce(new Error("storage is broken"));
    await expect(requestOrderDay(tasks)).rejects.toThrow(/No se pudo comprobar tu sesión/);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(requestOrderDay(tasks)).rejects.toThrow(/No se pudieron enviar tus tareas/);
  });

  it("gives up on a stalled request", async () => {
    fetchMock.mockImplementation(stalled);
    const pending = requestOrderDay(tasks);
    const outcome = expect(pending).rejects.toThrow(/tardando demasiado/);
    await vi.advanceTimersByTimeAsync(40_000);
    await outcome;
  });

  it("rejects with the abort, not with a message, when the caller aborts", async () => {
    fetchMock.mockImplementation(stalled);
    const controller = new AbortController();
    const pending = requestOrderDay(tasks, controller.signal);
    const outcome = expect(pending).rejects.not.toBeInstanceOf(OrderDayError);
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await outcome;
    // Already aborted: the request is sent aborted, and nothing is ordered.
    const aborted = new AbortController();
    aborted.abort();
    await expect(requestOrderDay(tasks, aborted.signal)).rejects.not.toBeInstanceOf(OrderDayError);
  });
});
