import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { MAX_IMPORT_BODY_LENGTH, MAX_IMPORT_CHARS } from "@/app/features/scanner/importPayload";
import { POST } from "@/app/api/import-tasks/route";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", async (importActual) => ({
  ...(await importActual<typeof import("@supabase/supabase-js")>()),
  createClient: vi.fn(() => ({ auth: { getUser } })),
}));

const TOKEN = "user-access-token";
const KEY = "test-anthropic-key";
const DOCUMENT = "Minuta confidencial: Ximena envía el informe el jueves. Camilo revisa el contrato.";
const body = {
  text: DOCUMENT,
  tracks: [
    { id: "guitar-0001", name: "Guitar", kind: "session-based" },
    { id: "ximka-0002", name: "XIMKA", kind: "task-based" },
    { id: "uni-0003", name: "Universidad", kind: "task-based" },
  ],
  todayLocal: "2026-12-19",
  weekdayLocal: "sábado",
};

const fetchMock = vi.fn<typeof fetch>();
const logged = vi.fn();

function send(payload: unknown = body, headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }) {
  return POST(
    new Request("http://localhost/api/import-tasks", {
      method: "POST",
      headers,
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    })
  );
}
/** A Messages API answer whose only text block is the JSON of those tasks. */
const claudeTasks = (tasks: unknown[], extra: object = {}) =>
  Response.json({
    type: "message",
    role: "assistant",
    content: [{ type: "text", text: JSON.stringify({ tasks }) }],
    stop_reason: "end_turn",
    ...extra,
  });
/** An error of the Claude API, with the shape its documentation gives. */
const claudeError = (status: number, type: string, message: string, details?: object) =>
  new Response(JSON.stringify({ type: "error", error: { type, message, ...(details && { details }) }, request_id: "req_test" }), {
    status,
  });
/** What the route sent to Claude. */
const sent = () => {
  const [url, init] = fetchMock.mock.calls[0];
  return { url: String(url), headers: new Headers(init?.headers), request: JSON.parse(String(init?.body)) };
};

/** Every failure answers { error } with one short sentence or two in Spanish: no JSON, no stack. */
async function expectError(response: Response, status: number, message: RegExp) {
  expect(response.status).toBe(status);
  const json = await response.json();
  expect(Object.keys(json)).toEqual(["error"]);
  expect(json.error).toMatch(message);
  expect(json.error).not.toMatch(/[{}<>]|Error|\bat /);
  expect(json.error.length).toBeLessThan(140);
}

describe("POST /api/import-tasks", () => {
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
    fetchMock.mockImplementation(() => Promise.resolve(claudeTasks([])));
  });

  afterEach(() => {
    // Whatever happened, the log never has the token, the key or the document.
    const log = logged.mock.calls.flat().map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join("\n");
    for (const secret of [TOKEN, KEY, "Minuta confidencial"]) expect(log).not.toContain(secret);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    logged.mockReset();
    getUser.mockReset();
  });

  describe("the session", () => {
    it("rejects a request without a token, without checking anything else", async () => {
      await expectError(await send(body, {}), 401, /sesión no es válida/);
      await expectError(await send(body, { Authorization: "Basic abc" }), 401, /sesión no es válida/);
      expect(getUser).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects a token Supabase doesn't know, and never calls Claude", async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: new AuthApiError("invalid JWT", 401, "bad_jwt") });
      await expectError(await send(), 401, /sesión no es válida/);
      expect(getUser).toHaveBeenCalledWith(TOKEN);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("asks to try again when Supabase can't be reached, instead of to sign in again", async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: new AuthRetryableFetchError("fetch failed", 0) });
      await expectError(await send(), 503, /No se pudo comprobar tu sesión/);
      getUser.mockRejectedValue(new Error("boom"));
      await expectError(await send(), 503, /No se pudo comprobar tu sesión/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it("is only for the accounts ANTHROPIC_ALLOWED_EMAILS names: nobody else gets to Claude", async () => {
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "otra@example.com");
    await expectError(await send(), 403, /no tiene permiso/);
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "");
    await expectError(await send(), 503, /ANTHROPIC_ALLOWED_EMAILS/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("the request", () => {
    it("rejects what isn't the JSON it expects, before calling Claude", async () => {
      await expectError(await send("esto no es json"), 400, /solicitud no es válida/);
      await expectError(await send({ ...body, text: "" }), 400, /no tiene texto/);
      await expectError(await send({ ...body, text: undefined }), 400, /Falta el texto/);
      await expectError(await send({ ...body, tracks: [] }), 400, /al menos un track/);
      await expectError(await send({ ...body, weekdayLocal: "lunes" }), 400, /fecha de tu dispositivo/);
      await expectError(await send({ ...body, defaultTrackId: "archivado" }), 400, /ya no está entre tus tracks/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects a body that is far too large, without reading the document", async () => {
      await expectError(await send({ ...body, text: "a".repeat(MAX_IMPORT_BODY_LENGTH) }), 413, /demasiado largo/);
      const declared = await send(body, { Authorization: `Bearer ${TOKEN}`, "content-length": String(MAX_IMPORT_BODY_LENGTH + 1) });
      await expectError(declared, 413, /demasiado largo/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("says so when the key is missing or can't be one, without calling Claude", async () => {
      vi.stubEnv("ANTHROPIC_API_KEY", "");
      await expectError(await send(), 503, /falta la clave de Anthropic/);
      vi.stubEnv("ANTHROPIC_API_KEY", "clave con\nsalto");
      await expectError(await send(), 502, /no está bien configurado/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("what goes to Claude", () => {
    it("is one request with the key in its header, the default model and 1600 tokens at most", async () => {
      expect((await send()).status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const { url, headers, request } = sent();
      expect(url).toBe("https://api.anthropic.com/v1/messages");
      expect(headers.get("x-api-key")).toBe(KEY);
      expect(headers.get("anthropic-version")).toBe("2023-06-01");
      expect(request.model).toBe("claude-haiku-5-5");
      expect(request.max_tokens).toBe(1600);
      expect(request.thinking).toEqual({ type: "disabled" });
      expect(request.messages[0].content).toContain(DOCUMENT);
      expect(request.messages[0].content).toContain("Hoy es sábado 2026-12-19.");
      // Neither the token nor the key travel in the body.
      expect(JSON.stringify(request)).not.toContain(TOKEN);
      expect(JSON.stringify(request)).not.toContain(KEY);
    });

    it("uses the model of ANTHROPIC_MODEL when there is one", async () => {
      vi.stubEnv("ANTHROPIC_MODEL", "claude-sonnet-5-6");
      await send();
      expect(sent().request.model).toBe("claude-sonnet-5-6");
      expect(sent().request).not.toHaveProperty("thinking");
      expect(sent().request.max_tokens).toBe(1600);
    });

    it("never carries more than 25.000 characters of the document", async () => {
      const long = `${"Punto del acta. ".repeat(3_000)}FINAL-DEL-DOCUMENTO`;
      expect(long.length).toBeGreaterThan(MAX_IMPORT_CHARS);
      expect((await send({ ...body, text: long })).status).toBe(200);
      const content: string = sent().request.messages[0].content;
      const document = content.slice(content.indexOf('"""\n') + 4, content.lastIndexOf('\n"""'));
      expect(document.length).toBeLessThanOrEqual(MAX_IMPORT_CHARS);
      expect(document.length).toBeGreaterThan(MAX_IMPORT_CHARS - 20);
      expect(content).not.toContain("FINAL-DEL-DOCUMENTO");
    });

    it("names the person whose tasks to keep only when one was given", async () => {
      await send();
      expect(sent().request.messages[0].content).not.toContain("Solo tareas de");
      fetchMock.mockClear();
      await send({ ...body, assigneeName: "  Ximena \n" });
      expect(sent().request.messages[0].content).toContain('Solo tareas de: "Ximena"');
      expect(sent().request.system).toMatch(/Descarta las que están asignadas claramente a otra persona/);
    });

    it("with «Automático», offers the tracks by alias; with a fixed track, none", async () => {
      await send();
      expect(sent().request.messages[0].content).toContain('[["t1","Guitar"],["t2","XIMKA"],["t3","Universidad"]]');
      expect(sent().request.output_config.format.schema.properties.tasks.items.properties.trackId.enum).toEqual(["t1", "t2", "t3"]);
      fetchMock.mockClear();
      await send({ ...body, defaultTrackId: "ximka-0002" });
      expect(sent().request.messages[0].content).not.toMatch(/XIMKA|Guitar|Tracks/);
      expect(sent().request.output_config.format.schema.properties.tasks.items.properties).not.toHaveProperty("trackId");
    });
  });

  describe("the answer", () => {
    it("is the photo scanner's contract: tasks with a text, a real track id, a date and done", async () => {
      fetchMock.mockResolvedValue(
        claudeTasks([
          { text: "Enviar el informe de ventas", trackId: "t2", date: "2026-12-24", done: false },
          { text: "Estudiar para el parcial", trackId: "t3", date: "2026-12-21", done: true },
        ])
      );
      const response = await send();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        tasks: [
          { text: "Enviar el informe de ventas", trackId: "ximka-0002", date: "2026-12-24", done: false },
          { text: "Estudiar para el parcial", trackId: "uni-0003", date: "2026-12-21", done: true },
        ],
      });
    });

    it("puts every task in the fixed track the user chose", async () => {
      fetchMock.mockResolvedValue(
        claudeTasks([
          { text: "Enviar el informe", date: "2026-12-24", done: false },
          { text: "Agendar la reunión", trackId: "t1", date: "2026-12-22", done: false },
        ])
      );
      const { tasks } = await (await send({ ...body, defaultTrackId: "uni-0003" })).json();
      expect(tasks.map((task: { trackId: string }) => task.trackId)).toEqual(["uni-0003", "uni-0003"]);
    });

    it("doesn't trust it: a broken track, date or text is repaired or dropped", async () => {
      fetchMock.mockResolvedValue(
        claudeTasks([
          { text: "  Llamar\nal proveedor ", trackId: "t99", date: "el jueves", done: "true" },
          { text: "", trackId: "t1", date: "2026-12-22", done: false },
          { text: "Llamar al proveedor", trackId: "t2", date: "2026-12-19", done: false },
          42,
        ])
      );
      // The unknown track is the default one (the first task-based) and the broken date is today:
      // the third task then says the same as the first, and only one stays.
      expect(await (await send()).json()).toEqual({
        tasks: [{ text: "Llamar al proveedor", trackId: "ximka-0002", date: "2026-12-19", done: false }],
      });
    });

    it("returns an empty list when the document has no tasks", async () => {
      const response = await send();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ tasks: [] });
    });

    it("explains an answer cut at the token limit, a refusal and one it can't read", async () => {
      fetchMock.mockResolvedValueOnce(claudeTasks([], { stop_reason: "max_tokens" }));
      await expectError(await send(), 422, /demasiadas tareas.*por partes/);
      fetchMock.mockResolvedValueOnce(claudeTasks([], { stop_reason: "refusal", stop_details: { category: "cyber" } }));
      await expectError(await send(), 422, /no quiso leer este documento/);
      fetchMock.mockResolvedValueOnce(Response.json({ content: [{ type: "text", text: "Aquí van las tareas:" }], stop_reason: "end_turn" }));
      await expectError(await send(), 502, /No se entendió la respuesta/);
      fetchMock.mockResolvedValueOnce(new Response("<html>bad gateway</html>"));
      await expectError(await send(), 502, /No se entendió la respuesta/);
    });
  });

  describe("the errors of Claude", () => {
    it("tells a spent balance or a spend limit from a moment of too many requests", async () => {
      fetchMock.mockResolvedValueOnce(claudeError(400, "billing_error", "Your credit balance is too low"));
      await expectError(await send(), 502, /no tiene saldo o llegó a su límite de gasto/);
      fetchMock.mockResolvedValueOnce(
        claudeError(429, "rate_limit_error", "spend limit", { error_code: "enforced_spend_limit_reached" })
      );
      await expectError(await send(), 502, /no tiene saldo o llegó a su límite de gasto/);
      fetchMock.mockResolvedValueOnce(claudeError(429, "rate_limit_error", "Too many requests"));
      await expectError(await send(), 429, /límite de uso de Claude/);
    });

    it("explains a wrong key or model, an overload, a rejected request and one that is too large", async () => {
      fetchMock.mockResolvedValueOnce(claudeError(401, "authentication_error", `invalid x-api-key ${KEY}`));
      await expectError(await send(), 502, /revisa la clave y el modelo/);
      fetchMock.mockResolvedValueOnce(claudeError(404, "not_found_error", "model: nope"));
      await expectError(await send(), 502, /revisa la clave y el modelo/);
      fetchMock.mockResolvedValueOnce(claudeError(529, "overloaded_error", "Overloaded"));
      await expectError(await send(), 503, /no está disponible en este momento/);
      fetchMock.mockResolvedValueOnce(claudeError(400, "invalid_request_error", "bad schema"));
      await expectError(await send(), 422, /no aceptó la solicitud/);
      fetchMock.mockResolvedValueOnce(claudeError(413, "request_too_large", "too large"));
      await expectError(await send(), 413, /demasiado largo/);
    });

    it("explains a request that takes too long, and one that never arrives", async () => {
      fetchMock.mockResolvedValueOnce(claudeError(504, "timeout_error", "timed out"));
      await expectError(await send(), 504, /tardó demasiado/);
      fetchMock.mockRejectedValueOnce(Object.assign(new Error("The operation timed out"), { name: "TimeoutError" }));
      await expectError(await send(), 504, /tardó demasiado/);
      fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
      await expectError(await send(), 502, /No se pudo contactar a Claude/);
    });
  });
});
