import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import type { CompressedImage } from "@/app/features/scanner/compressImage";
import { requestScan } from "@/app/features/scanner/requestScan";
import type { ScanTrack } from "@/app/features/scanner/scanPayload";

vi.mock("@/app/db/queries/_auth", () => ({ getAccessToken: vi.fn(), NO_SESSION_ERROR: "Sin sesión." }));

const image: CompressedImage = { base64: "aGVsbG8=", mimeType: "image/jpeg", dataUrl: "" };
const tracks: ScanTrack[] = [{ id: "uni", name: "Universidad", kind: "task-based" }];
const fetchMock = vi.fn<typeof fetch>();
const scan = (signal = new AbortController().signal) => requestScan(image, tracks, signal);

describe("requestScan", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-19T23:30:00-05:00"), toFake: ["Date", "setTimeout", "clearTimeout"] });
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

  it("sends the session token and the local date, and returns the tasks", async () => {
    const task = { text: "Leer", trackId: "uni", date: "2026-12-20", done: false };
    fetchMock.mockResolvedValue(Response.json({ tasks: [task] }));
    await expect(scan()).resolves.toEqual([task]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/scan-tasks");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer user-token");
    // 23:30 in Bogotá: already Sunday 20 in UTC.
    expect(JSON.parse(String(init?.body))).toEqual({
      imageBase64: "aGVsbG8=", mimeType: "image/jpeg", tracks, todayLocal: "2026-12-19", weekdayLocal: "sábado",
    });
  });

  it("shows the server's message, and its own when the answer isn't ours", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Se agotó la cuota." }, { status: 429 }));
    await expect(scan()).rejects.toThrow("Se agotó la cuota.");
    fetchMock.mockResolvedValueOnce(new Response("<html>FUNCTION_PAYLOAD_TOO_LARGE", { status: 413 }));
    await expect(scan()).rejects.toThrow(/demasiado grande/);
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    await expect(scan()).rejects.toThrow(/No se pudo leer la nota/);
  });

  it("explains a missing session and a network failure", async () => {
    vi.mocked(getAccessToken).mockRejectedValueOnce(new Error(NO_SESSION_ERROR));
    await expect(scan()).rejects.toThrow(NO_SESSION_ERROR);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(scan()).rejects.toThrow(/No se pudo enviar la foto/);
  });

  it("gives up on a stalled request", async () => {
    fetchMock.mockImplementation(
      (_url, init) => new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)))
    );
    const result = expect(scan()).rejects.toThrow(/tardando demasiado/);
    await vi.advanceTimersByTimeAsync(80_000);
    await result;
  });
});
