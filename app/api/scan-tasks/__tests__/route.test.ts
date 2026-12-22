import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { MAX_IMAGE_BASE64_LENGTH } from "@/app/features/scanner/scanPayload";
import { POST } from "@/app/api/scan-tasks/route";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", async (importActual) => ({
  ...(await importActual<typeof import("@supabase/supabase-js")>()),
  createClient: vi.fn(() => ({ auth: { getUser } })),
}));

const TOKEN = "user-access-token";
const KEY = "test-gemini-key";
const IMAGE = "aGVsbG8=";
const body = {
  imageBase64: IMAGE,
  mimeType: "image/jpeg",
  tracks: [
    { id: "guitar", name: "Guitar", kind: "session-based" },
    { id: "uni", name: "Universidad", kind: "task-based" },
  ],
  todayLocal: "2026-12-19",
  weekdayLocal: "sábado",
};

const fetchMock = vi.fn<typeof fetch>();
const logged = vi.fn();

function send(payload: unknown = body, headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }) {
  return POST(
    new Request("http://localhost/api/scan-tasks", {
      method: "POST",
      headers,
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    })
  );
}
const geminiAnswer = (text: string, candidate: object = {}) =>
  Response.json({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP", ...candidate }] });

/** Every failure answers { error } with one short sentence or two in Spanish: no JSON, no stack. */
async function expectError(response: Response, status: number, message: RegExp) {
  expect(response.status).toBe(status);
  const json = await response.json();
  expect(Object.keys(json)).toEqual(["error"]);
  expect(json.error).toMatch(message);
  expect(json.error).not.toMatch(/[{}<>]|Error|\bat /);
  expect(json.error.length).toBeLessThan(140);
}

describe("POST /api/scan-tasks", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubEnv("GEMINI_API_KEY", KEY);
    vi.stubEnv("GEMINI_MODEL", undefined);
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(logged);
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  });

  afterEach(() => {
    // Whatever happened, the log never has the token, the key or the image.
    const log = logged.mock.calls.flat().map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join("\n");
    for (const secret of [TOKEN, KEY, IMAGE]) expect(log).not.toContain(secret);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    getUser.mockReset();
    logged.mockReset();
  });

  it("401 without a token, without even asking Supabase", async () => {
    for (const headers of [{}, { Authorization: "" }, { Authorization: "Bearer " }, { Authorization: `Basic ${TOKEN}` }]) {
      await expectError(await send(body, headers as Record<string, string>), 401, /sesión no es válida/);
    }
    expect(getUser).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("401 with a token Supabase doesn't accept", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: new Error("invalid JWT") });
    await expectError(await send(), 401, /Vuelve a iniciar sesión/);
    expect(getUser).toHaveBeenCalledWith(TOKEN);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("503, still without calling Gemini, when Supabase can't be reached", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: new AuthRetryableFetchError("fetch failed", 0) });
    await expectError(await send(), 503, /No se pudo comprobar tu sesión/);
    getUser.mockRejectedValue(new Error("boom"));
    await expectError(await send(), 503, /No se pudo comprobar tu sesión/);
    // Its own failures say nothing about the session either.
    for (const status of [429, 500]) {
      getUser.mockResolvedValue({ data: { user: null }, error: new AuthApiError("boom", status, undefined) });
      await expectError(await send(), 503, /No se pudo comprobar tu sesión/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid type, no tracks and a body that isn't JSON", async () => {
    await expectError(await send({ ...body, mimeType: "image/gif" }), 415, /JPG, PNG o WebP/);
    await expectError(await send({ ...body, tracks: [] }), 400, /al menos un track/);
    await expectError(await send("{no json"), 400, /solicitud no es válida/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("413 for too large an image, before parsing it when content-length says so", async () => {
    const huge = { ...body, imageBase64: "A".repeat(MAX_IMAGE_BASE64_LENGTH + 1) };
    await expectError(await send(huge), 413, /demasiado grande/);
    await expectError(await send({ ...body, padding: "A".repeat(MAX_IMAGE_BASE64_LENGTH + 200_000) }), 413, /demasiado grande/);
    const headers = { Authorization: `Bearer ${TOKEN}`, "Content-Length": "9000000" };
    await expectError(await send("{no json", headers), 413, /demasiado grande/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains that the key is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", undefined);
    await expectError(await send(), 503, /falta la clave de Gemini/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a key that can't be sent is a configuration error, and stays out of the log", async () => {
    for (const key of [`${KEY}\n${KEY}`, `${KEY}\u200B`]) {
      vi.stubEnv("GEMINI_API_KEY", key);
      await expectError(await send(), 502, /revisa la clave y el modelo/);
    }
    expect(logged).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains each failure of Gemini", async () => {
    const failWith = (status: number, detail: string) =>
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: detail } }), { status }));
    failWith(429, "Resource has been exhausted");
    await expectError(await send(), 429, /cuota/);
    failWith(400, `API key not valid: ${KEY}`);
    await expectError(await send(), 502, /revisa la clave y el modelo/);
    failWith(404, "models/x is not found");
    await expectError(await send(), 502, /revisa la clave y el modelo/);
    failWith(400, "Unable to process input image.");
    await expectError(await send(), 422, /no pudo abrir esta imagen/);
    failWith(503, "The model is overloaded");
    await expectError(await send(), 503, /no está disponible/);
  });

  it("explains a network failure and a timeout", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expectError(await send(), 502, /No se pudo contactar a Gemini/);
    fetchMock.mockRejectedValueOnce(new DOMException("The operation timed out.", "TimeoutError"));
    await expectError(await send(), 504, /tardó demasiado/);
  });

  it("explains an answer it can't use", async () => {
    for (const answer of [() => geminiAnswer("Claro, estas son:"), () => new Response("<html>"), () => Response.json({})]) {
      fetchMock.mockResolvedValueOnce(answer());
      await expectError(await send(), 502, /No se entendió la respuesta/);
    }
    fetchMock.mockResolvedValueOnce(Response.json({ promptFeedback: { blockReason: "SAFETY" } }));
    await expectError(await send(), 422, /no quiso leer esta imagen/);
    fetchMock.mockResolvedValueOnce(geminiAnswer('{"tasks":[{"te', { finishReason: "MAX_TOKENS" }));
    await expectError(await send(), 422, /demasiado texto/);
  });

  it("returns the tasks already sanitized, with the key only in its header", async () => {
    const tasks = [
      { text: " Leer cap. 6 ", trackId: "uni", date: "2026-12-21", done: false },
      { text: "Afinar", trackId: "otro", date: "2026-02-31", done: true, extra: 1 },
    ];
    fetchMock.mockResolvedValueOnce(geminiAnswer(JSON.stringify({ tasks })));

    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      tasks: [
        { text: "Leer cap. 6", trackId: "uni", date: "2026-12-21", done: false },
        { text: "Afinar", trackId: "uni", date: "2026-12-19", done: true },
      ],
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe(KEY);
    expect(String(init?.body)).toContain(IMAGE);
    expect(String(init?.body)).not.toContain(TOKEN);
  });

  it("uses the model of GEMINI_MODEL", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-3.6-flash");
    fetchMock.mockResolvedValueOnce(geminiAnswer('{"tasks":[]}'));
    expect(await (await send()).json()).toEqual({ tasks: [] });
    expect(fetchMock.mock.calls[0][0]).toContain("/models/gemini-3.6-flash:generateContent");
  });
});
