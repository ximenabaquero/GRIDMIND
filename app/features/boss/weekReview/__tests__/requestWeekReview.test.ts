import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeekReviewPayload } from "@/app/features/boss/weekReview/reviewPayload";

const getAccessToken = vi.fn<() => Promise<string>>();
vi.mock("@/app/db/queries/_auth", () => ({
  NO_SESSION_ERROR: "No hay una sesión iniciada. Vuelve a iniciar sesión.",
  getAccessToken: () => getAccessToken(),
}));

import { WeekReviewError, requestWeekReview } from "@/app/features/boss/weekReview/requestWeekReview";

const payload: WeekReviewPayload = {
  weekId: "2026-W51",
  pct: 75,
  tier: "wounded",
  previousPct: null,
  boss: "La Distracción",
  tracks: [{ name: "Guitar", target: 4, days: [true, false, true, true, false, false, false], streak: 0 }],
  gym: null,
};
const review = { good: "Guitar 3 de 4.", slipped: "Faltó un día.", next: "Toca el jueves.", bossLine: "Casi." };

const answer = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  getAccessToken.mockReset().mockResolvedValue("token-123");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("requestWeekReview", () => {
  it("posts the payload to the route with the session's token", async () => {
    fetchMock.mockResolvedValue(answer(200, review));
    await expect(requestWeekReview(payload)).resolves.toEqual(review);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/week-review");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer token-123", "Content-Type": "application/json" });
    expect(JSON.parse(String(init.body))).toEqual(payload);
  });

  it("cleans the report it gets back", async () => {
    fetchMock.mockResolvedValue(answer(200, { ...review, good: "  Guitar 3 de 4.  ", sobra: true }));
    await expect(requestWeekReview(payload)).resolves.toEqual(review);
  });

  it("shows the server's own message when it refuses", async () => {
    fetchMock.mockResolvedValue(answer(503, { error: "El resumen semanal aún no está configurado: falta la clave de Anthropic en el servidor." }));
    await expect(requestWeekReview(payload)).rejects.toThrow("falta la clave de Anthropic");
  });

  it("gives a plain message for an answer it cannot read", async () => {
    fetchMock.mockResolvedValue(answer(502, "<html>Bad gateway</html>"));
    const error = await requestWeekReview(payload).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WeekReviewError);
    expect((error as Error).message).toBe("No se pudo preparar el informe. Inténtalo de nuevo.");
  });

  it("does not show an incomplete report", async () => {
    fetchMock.mockResolvedValue(answer(200, { good: "Solo esto." }));
    await expect(requestWeekReview(payload)).rejects.toBeInstanceOf(WeekReviewError);
  });

  it("says the connection failed when the request does not arrive", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(requestWeekReview(payload)).rejects.toThrow("No se pudo pedir el informe");
  });

  it("asks nothing without a session", async () => {
    getAccessToken.mockRejectedValue(new Error("No hay una sesión iniciada. Vuelve a iniciar sesión."));
    await expect(requestWeekReview(payload)).rejects.toThrow("No hay una sesión iniciada");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
