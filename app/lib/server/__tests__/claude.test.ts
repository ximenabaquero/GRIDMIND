import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rejectCaller } from "@/app/lib/server/claude";
import type { ClaudeFeature } from "@/app/lib/server/claude";

// Who may call the routes that ask Claude. What they do with a request that gets in is in the
// tests of each route (app/api/*/__tests__/route.test.ts).

const getUser = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", async (importActual) => ({
  ...(await importActual<typeof import("@supabase/supabase-js")>()),
  createClient: vi.fn(() => ({ auth: { getUser } })),
}));

const TOKEN = "user-access-token";
const FEATURE: ClaudeFeature = { tag: "[test]", timeoutMs: 1_000, noKey: "Sin clave.", badConfig: "Mal.", timeout: "Tarde." };
const logged = vi.fn();

const signedInAs = (user: object) => getUser.mockResolvedValue({ data: { user: { id: "user-1", ...user } }, error: null });
const CONFIRMED = { email: "Yo@Example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };

/** What a request gets: null when it may go on, or the status and the message. */
async function answerTo(headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }) {
  const rejection = await rejectCaller(new Request("http://localhost/api/test", { method: "POST", headers }), FEATURE);
  return rejection && { status: rejection.status, ...((await rejection.json()) as { error: string }) };
}

describe("rejectCaller", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "yo@example.com");
    vi.spyOn(console, "error").mockImplementation(logged);
    signedInAs(CONFIRMED);
  });

  afterEach(() => {
    expect(JSON.stringify(logged.mock.calls)).not.toContain(TOKEN);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    getUser.mockReset();
    logged.mockReset();
  });

  it("lets in the accounts the list names, whatever their case and the spaces around them", async () => {
    for (const list of ["yo@example.com", " otra@example.com , YO@example.com ", "yo@example.com,"]) {
      vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", list);
      expect(await answerTo()).toBeNull();
    }
  });

  it("403 for a signed-in account that the list doesn't name", async () => {
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "otra@example.com, yo@example.org");
    expect(await answerTo()).toEqual({ status: 403, error: expect.stringMatching(/no tiene permiso/) });
  });

  it("is for nobody while the list is empty: every call is billed to whoever runs the app", async () => {
    for (const list of [undefined, "", "  ", " , "]) {
      vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", list);
      expect(await answerTo()).toEqual({ status: 503, error: expect.stringMatching(/ANTHROPIC_ALLOWED_EMAILS/) });
    }
    expect(logged).toHaveBeenCalledWith("[test] ANTHROPIC_ALLOWED_EMAILS is not set");
  });

  it("is for every account only when the list says so with a *", async () => {
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "*");
    expect(await answerTo()).toBeNull();
    signedInAs({ email: "cualquiera@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" });
    expect(await answerTo()).toBeNull();
    signedInAs({});
    expect(await answerTo()).toBeNull();
  });

  it("doesn't take an email that was never confirmed for one of the list", async () => {
    signedInAs({ email: "yo@example.com" });
    expect(await answerTo()).toMatchObject({ status: 403 });
    signedInAs({ email: "yo@example.com", email_confirmed_at: null });
    expect(await answerTo()).toMatchObject({ status: 403 });
    signedInAs({});
    expect(await answerTo()).toMatchObject({ status: 403 });
  });

  it("checks the session first: without one it is a 401, whatever the list says", async () => {
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "*");
    expect(await answerTo({})).toMatchObject({ status: 401 });
    expect(getUser).not.toHaveBeenCalled();
    getUser.mockResolvedValue({ data: { user: null }, error: new Error("invalid JWT") });
    expect(await answerTo()).toMatchObject({ status: 401 });
    vi.stubEnv("ANTHROPIC_ALLOWED_EMAILS", "");
    expect(await answerTo()).toMatchObject({ status: 401 });
  });
});
