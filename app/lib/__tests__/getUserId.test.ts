import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, getUserId, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import { supabase } from "@/app/lib/supabase";

// The real client is created at import time from NEXT_PUBLIC_* env vars: stub its auth API.
vi.mock("@/app/lib/supabase", () => ({
  supabase: { auth: { getSession: vi.fn(), getUser: vi.fn() } },
}));

const auth = supabase.auth as unknown as {
  getSession: ReturnType<typeof vi.fn>;
  getUser: ReturnType<typeof vi.fn>;
};

describe("getUserId", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the stored session's user id without asking the auth server", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } }, error: null });
    await expect(getUserId()).resolves.toBe("user-1");
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it("throws a clear error when there is no session", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(getUserId()).rejects.toThrow(NO_SESSION_ERROR);
  });

  it("rethrows a failed session read (e.g. a refresh that failed)", async () => {
    const failure = new Error("refresh failed");
    auth.getSession.mockResolvedValue({ data: { session: null }, error: failure });
    await expect(getUserId()).rejects.toBe(failure);
  });
});

describe("getAccessToken", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the stored session's token", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { access_token: "token-1" } }, error: null });
    await expect(getAccessToken()).resolves.toBe("token-1");
  });

  it("throws the same errors as getUserId", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(getAccessToken()).rejects.toThrow(NO_SESSION_ERROR);
    const failure = new Error("refresh failed");
    auth.getSession.mockResolvedValue({ data: { session: null }, error: failure });
    await expect(getAccessToken()).rejects.toBe(failure);
  });
});
