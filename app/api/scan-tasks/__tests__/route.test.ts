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
const KEY = "test-anthropic-key";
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
/** A Messages API answer whose only text block is `text`. */
const claudeAnswer = (text: string, extra: object = {}) =>
  Response.json({
    type: "message",
    role: "assistant",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    ...extra,
  });
/** An error of the Claude API, with the shape its documentation gives. */
const claudeError = (status: number, type: string, message: string, details?: object) =>
  new Response(JSON.stringify({ type: "error", error: { type, message, ...(details && { details }) }, request_id: "req_test" }), {
    status,
  });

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
    vi.stubEnv("ANTHROPIC_API_KEY", KEY);
    vi.stubEnv("ANTHROPIC_MODEL", undefined);
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(logged);
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "yo@example.com");
    getUser.mockResolvedValue({
      data: { user: { id: "user-1", email: "yo@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" } },
      error: null,
    });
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

  it("is only for the accounts ANTHROPIC_ALLOWED_EMAILS names: nobody else gets to Claude", async () => {
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "otra@example.com");
    await expectError(await send(), 403, /no tiene permiso/);
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "");
    await expectError(await send(), 503, /ANTHROPIC_ALLOWED_EMAILS/);
    expect(fetchMock).not.toHaveBeenCalled();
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

  it("503, still without calling Claude, when Supabase can't be reached", async () => {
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
    vi.stubEnv("ANTHROPIC_API_KEY", undefined);
    await expectError(await send(), 503, /falta la clave de Anthropic/);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a key that can't be sent is a configuration error, and stays out of the log", async () => {
    for (const key of [`${KEY}\n${KEY}`, `${KEY}\u200B`]) {
      vi.stubEnv("ANTHROPIC_API_KEY", key);
      await expectError(await send(), 502, /revisa la clave y el modelo/);
    }
    expect(logged).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains each failure of the Claude API, and logs its status and its detail", async () => {
    const spendCap = { error_code: "enforced_spend_limit_reached" };
    const cases: [answer: Response, status: number, message: RegExp][] = [
      [claudeError(401, "authentication_error", `invalid x-api-key: ${KEY}`), 502, /revisa la clave y el modelo de Anthropic/],
      [claudeError(403, "permission_error", "Your API key does not have permission"), 502, /revisa la clave y el modelo/],
      [claudeError(404, "not_found_error", "model: claude-x"), 502, /revisa la clave y el modelo/],
      [claudeError(429, "rate_limit_error", "Rate limited"), 429, /límite de uso de Claude/],
      // The monthly spend cap is a 429 as well, but waiting a moment doesn't lift it.
      [claudeError(429, "rate_limit_error", "You have reached your API usage limits", spendCap), 502, /no tiene saldo o llegó a su límite de gasto/],
      [claudeError(402, "billing_error", "Payment required"), 502, /no tiene saldo o llegó a su límite de gasto/],
      [claudeError(400, "invalid_request_error", "Could not process image"), 422, /no aceptó esta foto/],
      [claudeError(413, "request_too_large", "Request exceeds the maximum size"), 413, /demasiado grande/],
      [claudeError(500, "api_error", "Internal server error"), 503, /no está disponible/],
      [claudeError(529, "overloaded_error", "Overloaded"), 503, /no está disponible/],
      [claudeError(504, "timeout_error", "Request timed out"), 504, /Claude tardó demasiado/],
      [claudeError(500, "timeout_error", "Request timed out"), 504, /Claude tardó demasiado/],
      // Not even JSON: a proxy on the way.
      [new Response("Bad gateway", { status: 502 }), 503, /no está disponible/],
    ];
    for (const [answer, status, message] of cases) {
      fetchMock.mockResolvedValueOnce(answer);
      await expectError(await send(), status, message);
    }

    expect(logged).toHaveBeenCalledTimes(cases.length);
    const [what, detail] = logged.mock.calls[0];
    expect(what).toContain("claude-haiku-5-5");
    expect(what).toContain("HTTP 401");
    expect(detail).toContain("authentication_error");
    // The key that the error quoted is masked (afterEach checks the whole log too).
    expect(detail).toContain("invalid x-api-key: [key]");
  });

  it("explains a network failure and a timeout", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expectError(await send(), 502, /No se pudo contactar a Claude/);
    fetchMock.mockRejectedValueOnce(new DOMException("The operation timed out.", "TimeoutError"));
    await expectError(await send(), 504, /Claude tardó demasiado/);
  });

  it("explains an answer it can't use", async () => {
    const unusable = [
      () => claudeAnswer("Claro, estas son:"),
      () => new Response("<html>"),
      () => Response.json({}),
      // Only "end_turn" promises the JSON that was asked for.
      () => claudeAnswer('{"tasks":[]}', { stop_reason: "tool_use" }),
    ];
    for (const answer of unusable) {
      fetchMock.mockResolvedValueOnce(answer());
      await expectError(await send(), 502, /No se entendió la respuesta de Claude/);
    }
    const refusal = { stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" } };
    fetchMock.mockResolvedValueOnce(claudeAnswer("", refusal));
    await expectError(await send(), 422, /Claude no quiso leer esta imagen/);
    fetchMock.mockResolvedValueOnce(claudeAnswer('{"tasks":[{"te', { stop_reason: "max_tokens" }));
    await expectError(await send(), 422, /demasiado texto/);
  });

  it("returns the tasks already sanitized, with the key only in its header", async () => {
    const tasks = [
      { text: " Leer cap. 6 ", trackId: "uni", date: "2026-12-21", done: false },
      { text: "Afinar", trackId: "otro", date: "2026-02-31", done: true, extra: 1 },
    ];
    fetchMock.mockResolvedValueOnce(claudeAnswer(JSON.stringify({ tasks })));

    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      tasks: [
        { text: "Leer cap. 6", trackId: "uni", date: "2026-12-21", done: false },
        { text: "Afinar", trackId: "uni", date: "2026-12-19", done: true },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("x-api-key")).toBe(KEY);
    expect(headers.get("anthropic-version")).toBe("2023-06-01");
    expect(headers.get("content-type")).toBe("application/json");

    const sent = String(init?.body);
    expect(sent).not.toContain(TOKEN);
    expect(sent).not.toContain(KEY);
    const { model, messages } = JSON.parse(sent);
    expect(model).toBe("claude-haiku-5-5");
    expect(messages[0].content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: IMAGE },
    });
  });

  it("uses the model of ANTHROPIC_MODEL, and reads an answer that starts with thinking", async () => {
    vi.stubEnv("ANTHROPIC_MODEL", "claude-sonnet-5-6");
    const content = [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: '```json\n{"tasks":[]}\n```' },
    ];
    fetchMock.mockResolvedValueOnce(Response.json({ content, stop_reason: "end_turn" }));
    expect(await (await send()).json()).toEqual({ tasks: [] });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).model).toBe("claude-sonnet-5-6");
  });
});
