import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import type { Cell } from "@/app/lib/types";
import { indexStoredTasks } from "@/app/features/scanner/duplicates";
import { MAX_IMPORT_CHARS } from "@/app/features/scanner/importPayload";
import { requestImport } from "@/app/features/scanner/requestImport";
import type { ImportRequest } from "@/app/features/scanner/requestImport";
import type { ScanTrack } from "@/app/features/scanner/scanPayload";
import { cellOf, isRepeated, toScanRows } from "@/app/features/scanner/scanRows";

vi.mock("@/app/db/queries/_auth", () => ({ getAccessToken: vi.fn(), NO_SESSION_ERROR: "Sin sesión." }));

const tracks: ScanTrack[] = [
  { id: "uni", name: "Universidad", kind: "task-based" },
  { id: "ximka", name: "XIMKA", kind: "task-based" },
];
const fetchMock = vi.fn<typeof fetch>();
const request = (changes: Partial<ImportRequest> = {}, signal = new AbortController().signal) =>
  requestImport({ text: "Enviar el informe el jueves.", defaultTrackId: null, assigneeName: "", ...changes }, tracks, signal);
const sentBody = () => JSON.parse(String(fetchMock.mock.calls[0][1]?.body));

describe("requestImport", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-19T23:30:00-05:00"), toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(getAccessToken).mockResolvedValue("user-token");
    vi.spyOn(console, "error").mockImplementation(() => {});
    // A new answer each time: a Response can be read only once.
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ tasks: [] })));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it("sends the text, the tracks, the local date and the session token, and returns the tasks", async () => {
    const task = { text: "Enviar el informe", trackId: "ximka", date: "2026-12-24", done: false };
    fetchMock.mockResolvedValue(Response.json({ tasks: [task] }));
    await expect(request()).resolves.toEqual([task]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/import-tasks");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer user-token");
    // 23:30 in Bogotá: already Sunday 20 in UTC. Nothing chosen: no track and no name travel.
    expect(sentBody()).toEqual({
      text: "Enviar el informe el jueves.",
      tracks,
      todayLocal: "2026-12-19",
      weekdayLocal: "sábado",
    });
  });

  it("sends the fixed track and the name only when they were chosen", async () => {
    await request({ defaultTrackId: "ximka", assigneeName: "  Ximena \n" });
    expect(sentBody()).toMatchObject({ defaultTrackId: "ximka", assigneeName: "Ximena" });
    fetchMock.mockClear();
    await request({ assigneeName: "   " });
    expect(sentBody()).not.toHaveProperty("assigneeName");
    expect(sentBody()).not.toHaveProperty("defaultTrackId");
  });

  it("never sends more than 25.000 characters of a huge document", async () => {
    await request({ text: `${"Acta de la reunión. ".repeat(5_000)}\r\n\r\n\r\n` });
    const { text } = sentBody();
    expect(text.length).toBeLessThanOrEqual(MAX_IMPORT_CHARS);
    expect(text.length).toBeGreaterThan(MAX_IMPORT_CHARS - 30);
    expect(String(fetchMock.mock.calls[0][1]?.body).length).toBeLessThan(MAX_IMPORT_CHARS + 500);
  });

  it("checks the tasks of the answer again: an unknown track and a broken date don't get through", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        tasks: [
          { text: " Enviar\nel informe ", trackId: "otro", date: "pronto", done: "sí" },
          { text: "", trackId: "uni", date: "2026-12-24", done: false },
          "ruido",
        ],
      })
    );
    await expect(request()).resolves.toEqual([{ text: "Enviar el informe", trackId: "uni", date: "2026-12-19", done: false }]);
  });

  it("shows the server's message, and its own when the answer isn't ours", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "El importador aún no está configurado." }, { status: 503 }));
    await expect(request()).rejects.toThrow("El importador aún no está configurado.");
    fetchMock.mockResolvedValueOnce(new Response("<html>FUNCTION_PAYLOAD_TOO_LARGE", { status: 413 }));
    await expect(request()).rejects.toThrow(/texto es demasiado largo/);
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    await expect(request()).rejects.toThrow(/No se pudieron extraer las tareas/);
  });

  it("explains a missing session and a network failure, without calling the route for the first", async () => {
    vi.mocked(getAccessToken).mockRejectedValueOnce(new Error(NO_SESSION_ERROR));
    await expect(request()).rejects.toThrow(NO_SESSION_ERROR);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(request()).rejects.toThrow(/No se pudo enviar el texto/);
  });

  it("stops when the user closes the scanner, and gives up on a stalled request", async () => {
    fetchMock.mockImplementation(
      (_url, init) => new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)))
    );
    const closing = new AbortController();
    const closed = request({}, closing.signal);
    await vi.advanceTimersByTimeAsync(10);
    closing.abort();
    await expect(closed).rejects.toMatchObject({ name: "AbortError" });

    const stalled = request();
    const outcome = expect(stalled).rejects.toThrow(/tardando demasiado/);
    await vi.advanceTimersByTimeAsync(75_000);
    await outcome;
  });
});

describe("the tasks of a document and the ones a day already has", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(getAccessToken).mockResolvedValue("user-token");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("go through the scanner's own check: a repeated one starts left out", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        tasks: [
          { text: "Enviar el informe de ventas", trackId: "ximka", date: "2026-12-24", done: false },
          { text: "ENVIAR  el informé de ventas", trackId: "uni", date: "2026-12-24", done: false },
          { text: "Agendar la reunión", trackId: "ximka", date: "2026-12-24", done: false },
        ],
      })
    );
    const tasks = await request();
    // What that day of XIMKA already has, as the scanner reads it from the database.
    const { cellId, weekId, dayIndex } = cellOf("ximka", "2026-12-24");
    const storedCell = {
      id: cellId,
      trackId: "ximka",
      weekId,
      dayIndex,
      status: "in-progress",
      items: [{ id: "a", text: "enviar el informe de ventas", done: true }],
    } as Cell;
    const stored = indexStoredTasks([storedCell]);

    const rows = toScanRows(tasks, stored);
    expect(rows.map((row) => row.include)).toEqual([false, true, true]);
    expect(rows.map((row) => isRepeated(row, stored))).toEqual([true, false, false]);
    // Without that reading nothing is left out: the review goes on.
    expect(toScanRows(tasks, null).every((row) => row.include)).toBe(true);
  });
});
