import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { MAX_REVIEW_BODY_LENGTH } from "@/app/features/boss/weekReview/reviewPayload";
import { REVIEW_MAX_TOKENS } from "@/app/features/boss/weekReview/reviewPrompt";
import { POST } from "@/app/api/week-review/route";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", async (importActual) => ({
  ...(await importActual<typeof import("@supabase/supabase-js")>()),
  createClient: vi.fn(() => ({ auth: { getUser } })),
}));

const TOKEN = "user-access-token";
const KEY = "test-anthropic-key";
const body = {
  weekId: "2026-W51",
  pct: 58,
  tier: "defeat",
  previousPct: 85,
  boss: "La Distracción",
  tracks: [
    { name: "Guitar", target: 7, days: [true, true, false, true, true, false, false], streak: 2 },
    { name: "Meditar", target: 5, days: [false, false, false, false, false, false, false], streak: 0 },
  ],
  gym: null,
};
const review = {
  good: "Guitar aguantó cuatro días y mantiene su racha.",
  slipped: "Meditar no arrancó ningún día.",
  next: "Baja la meta de Meditar a dos días y hazlo después de Guitar.",
  bossLine: "Otra semana así y me quedo con tu tablero.",
};

const fetchMock = vi.fn<typeof fetch>();
const logged = vi.fn();

function send(payload: unknown = body, headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }) {
  return POST(
    new Request("http://localhost/api/week-review", {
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
/** The request that was sent to Claude. */
const sentToClaude = () => {
  const [url, init] = fetchMock.mock.calls[0];
  return { url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) };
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

describe("POST /api/week-review", () => {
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
    // Whatever happened, the log never has the token or the key.
    const log = logged.mock.calls.flat().map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join("\n");
    for (const secret of [TOKEN, KEY]) expect(log).not.toContain(secret);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    getUser.mockReset();
    logged.mockReset();
  });

  describe("session", () => {
    it("401 without a token, without even asking Supabase", async () => {
      for (const headers of [{}, { Authorization: "" }, { Authorization: "Bearer " }, { Authorization: `Basic ${TOKEN}` }]) {
        await expectError(await send(body, headers as Record<string, string>), 401, /sesión no es válida/);
      }
      expect(getUser).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("401 with a token Supabase doesn't accept", async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: new AuthApiError("invalid JWT", 403, "bad_jwt") });
      await expectError(await send(), 401, /Vuelve a iniciar sesión/);
      expect(getUser).toHaveBeenCalledWith(TOKEN);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("503 when Supabase can't check the session, without asking Claude", async () => {
      getUser.mockResolvedValueOnce({ data: { user: null }, error: new AuthRetryableFetchError("fetch failed", 0) });
      await expectError(await send(), 503, /No se pudo comprobar tu sesión/);
      getUser.mockRejectedValueOnce(new Error("boom"));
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

  describe("request", () => {
    it("400 for a body that isn't the expected JSON, without asking Claude", async () => {
      const [first] = body.tracks;
      const bad: unknown[] = [
        "{not json",
        "null",
        {},
        { ...body, weekId: "2026-12-14" },
        { ...body, tier: "draw" },
        { ...body, pct: "58" },
        { ...body, tracks: [] },
        { ...body, tracks: [{ ...first, days: [true] }] },
        { ...body, tracks: [{ ...first, target: 9 }] },
        { ...body, gym: { goalDays: 4 } },
      ];
      for (const payload of bad) await expectError(await send(payload), 400, /no es válida|al menos un track/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("413 for a body that is too large, without asking Claude", async () => {
      const huge = { ...body, boss: "x".repeat(MAX_REVIEW_BODY_LENGTH) };
      await expectError(await send(huge), 413, /no es válida/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("configuration", () => {
    it("503 without the key on the server", async () => {
      vi.stubEnv("ANTHROPIC_API_KEY", "");
      await expectError(await send(), 503, /falta la clave de Anthropic/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("502 for a key with characters that can't be part of one, without sending it", async () => {
      vi.stubEnv("ANTHROPIC_API_KEY", `${KEY}\nextra`);
      await expectError(await send(), 502, /no está bien configurado/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("asking Claude", () => {
    it("answers the four lines of the report", async () => {
      fetchMock.mockResolvedValue(claudeAnswer(JSON.stringify(review)));
      const response = await send();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(review);
    });

    it("sends the key in its header, the cheap default model and a hard token limit", async () => {
      fetchMock.mockResolvedValue(claudeAnswer(JSON.stringify(review)));
      await send();
      const sent = sentToClaude();
      expect(sent.url).toBe("https://api.anthropic.com/v1/messages");
      expect(sent.headers["x-api-key"]).toBe(KEY);
      expect(sent.body.model).toBe("claude-haiku-5-5");
      expect(sent.body.max_tokens).toBe(REVIEW_MAX_TOKENS);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("uses the model of ANTHROPIC_MODEL when it is set", async () => {
      vi.stubEnv("ANTHROPIC_MODEL", "claude-sonnet-5-6");
      fetchMock.mockResolvedValue(claudeAnswer(JSON.stringify(review)));
      await send();
      expect(sentToClaude().body.model).toBe("claude-sonnet-5-6");
    });

    it("sends only the week's numbers and the track names, never extra fields of the request", async () => {
      fetchMock.mockResolvedValue(claudeAnswer(JSON.stringify(review)));
      await send({
        ...body,
        tasks: ["Entregar el taller de cálculo"],
        tracks: body.tracks.map((track) => ({ ...track, tasks: ["Practicar escalas pentatónicas"] })),
      });
      const text = JSON.stringify(sentToClaude().body);
      expect(text).toContain("Guitar");
      expect(text).toContain("2026-W51");
      expect(text).not.toMatch(/taller|pentatónicas/);
      expect(text).not.toContain(TOKEN);
    });

    it("cleans the report before answering it", async () => {
      fetchMock.mockResolvedValue(claudeAnswer(JSON.stringify({ ...review, good: `Guitar\naguantó ${"a".repeat(500)}`, extra: "x" })));
      const json = await (await send()).json();
      expect(Object.keys(json)).toEqual(["good", "slipped", "next", "bossLine"]);
      expect(json.good).not.toMatch(/\n/);
      expect(json.good.length).toBeLessThanOrEqual(200);
    });
  });

  describe("when Claude fails", () => {
    it("429 when the usage limit was reached", async () => {
      fetchMock.mockResolvedValue(claudeError(429, "rate_limit_error", "Too many requests"));
      await expectError(await send(), 429, /límite de uso de Claude/);
    });

    it("502 about the balance when the account can't pay", async () => {
      fetchMock.mockResolvedValueOnce(claudeError(402, "billing_error", "Your credit balance is too low"));
      await expectError(await send(), 502, /no tiene saldo/);
      fetchMock.mockResolvedValueOnce(
        claudeError(429, "rate_limit_error", "Spend limit", { error_code: "enforced_spend_limit_reached" })
      );
      await expectError(await send(), 502, /límite de gasto/);
    });

    it("503 when Claude is overloaded and 502 when the key or the model is wrong", async () => {
      fetchMock.mockResolvedValueOnce(claudeError(529, "overloaded_error", "Overloaded"));
      await expectError(await send(), 503, /no está disponible/);
      fetchMock.mockResolvedValueOnce(claudeError(401, "authentication_error", `invalid x-api-key ${KEY}`));
      await expectError(await send(), 502, /no está bien configurado/);
      fetchMock.mockResolvedValueOnce(claudeError(400, "invalid_request_error", "bad request"));
      await expectError(await send(), 502, /no aceptó la solicitud/);
    });

    it("504 when Claude takes too long and 502 when it can't be reached", async () => {
      fetchMock.mockRejectedValueOnce(new DOMException("The operation timed out.", "TimeoutError"));
      await expectError(await send(), 504, /tardó demasiado/);
      fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
      await expectError(await send(), 502, /No se pudo contactar a Claude/);
    });

    it("422 when Claude declines", async () => {
      fetchMock.mockResolvedValue(claudeAnswer("", { stop_reason: "refusal", stop_details: { category: "other" } }));
      await expectError(await send(), 422, /no quiso resumir/);
    });

    it("502 when the answer was cut or can't be read", async () => {
      fetchMock.mockResolvedValueOnce(claudeAnswer(JSON.stringify(review).slice(0, 60), { stop_reason: "max_tokens" }));
      await expectError(await send(), 502, /quedó cortada/);
      fetchMock.mockResolvedValueOnce(claudeAnswer("Aquí tienes tu resumen."));
      await expectError(await send(), 502, /No se entendió la respuesta/);
      fetchMock.mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 200 }));
      await expectError(await send(), 502, /No se entendió la respuesta/);
    });
  });
});
