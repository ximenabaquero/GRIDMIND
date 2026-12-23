import { beforeEach, describe, expect, it, vi } from "vitest";
import { getGymWeekSummaries, isMissingTableError } from "@/app/db/queries/gymSummaries";
import { NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import { supabase } from "@/app/lib/supabase";

// The real client is created at import time from NEXT_PUBLIC_* env vars: stub what the
// query uses. Nothing here talks to a real project.
vi.mock("@/app/lib/supabase", () => ({
  supabase: { auth: { getSession: vi.fn() }, from: vi.fn() },
}));

const client = supabase as unknown as {
  auth: { getSession: ReturnType<typeof vi.fn> };
  from: ReturnType<typeof vi.fn>;
};

/** A query builder whose last step answers `result`; it records every step. */
function query(result: { data: unknown; error: unknown }) {
  const builder = {
    select: vi.fn<(columns: string) => unknown>(),
    eq: vi.fn<(column: string, value: string) => unknown>(),
    gte: vi.fn<(column: string, value: string) => unknown>(),
    order: vi.fn<(column: string, options: { ascending: boolean }) => unknown>(),
  };
  builder.select.mockReturnValue(builder);
  builder.eq.mockReturnValue(builder);
  builder.gte.mockReturnValue(builder);
  builder.order.mockResolvedValue(result);
  client.from.mockReturnValue(builder);
  return builder;
}

const ROW = {
  week_key: "2026-12-14",
  goal_days: 4,
  completed_dates: ["2026-12-14"],
  started_dates: [],
  volume_kg: 5000,
  volume_estimated: false,
  streak_weeks: 2,
  records: [],
  last_completed_at: null,
  updated_at: "2026-12-14T22:00:00+00:00",
};

describe("getGymWeekSummaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.auth.getSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } }, error: null });
  });

  it("reads only the signed-in user's weeks from the given Monday on, oldest first", async () => {
    const builder = query({ data: [ROW], error: null });
    const summaries = await getGymWeekSummaries("2026-10-26");

    expect(client.from).toHaveBeenCalledWith("gym_week_summaries");
    expect(builder.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(builder.gte).toHaveBeenCalledWith("week_key", "2026-10-26");
    expect(builder.order).toHaveBeenCalledWith("week_key", { ascending: true });
    expect(summaries).toHaveLength(1);
    expect(summaries?.[0]).toMatchObject({ weekKey: "2026-12-14", goalDays: 4, streakWeeks: 2, volumeKg: 5000 });
  });

  it("asks for the columns of the contract and nothing else", async () => {
    const builder = query({ data: [], error: null });
    await getGymWeekSummaries("2026-10-26");
    const columns = String(builder.select.mock.calls[0]?.[0]).split(",").map((c) => c.trim()).sort();
    expect(columns).toEqual(Object.keys(ROW).sort());
  });

  it("answers an empty list when there are no rows", async () => {
    query({ data: null, error: null });
    await expect(getGymWeekSummaries("2026-10-26")).resolves.toEqual([]);
  });

  it("leaves out the rows it cannot read", async () => {
    query({ data: [{ ...ROW, week_key: "no es una fecha" }, ROW], error: null });
    const summaries = await getGymWeekSummaries("2026-10-26");
    expect(summaries?.map((s) => s.weekKey)).toEqual(["2026-12-14"]);
  });

  it("answers null, not an error, when the table does not exist yet", async () => {
    query({ data: null, error: { code: "PGRST205", message: "Could not find the table" } });
    await expect(getGymWeekSummaries("2026-10-26")).resolves.toBeNull();

    query({ data: null, error: { code: "42P01", message: "relation does not exist" } });
    await expect(getGymWeekSummaries("2026-10-26")).resolves.toBeNull();
  });

  it("throws any other failure", async () => {
    const failure = { code: "42501", message: "permission denied" };
    query({ data: null, error: failure });
    await expect(getGymWeekSummaries("2026-10-26")).rejects.toBe(failure);
  });

  it("does not query without a session", async () => {
    client.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(getGymWeekSummaries("2026-10-26")).rejects.toThrow(NO_SESSION_ERROR);
    expect(client.from).not.toHaveBeenCalled();
  });
});

describe("isMissingTableError", () => {
  it("recognises both ways of saying the table is not there", () => {
    expect(isMissingTableError({ code: "PGRST205" })).toBe(true);
    expect(isMissingTableError({ code: "42P01" })).toBe(true);
  });

  it("is false for anything else", () => {
    expect(isMissingTableError({ code: "42501" })).toBe(false);
    expect(isMissingTableError(new Error("offline"))).toBe(false);
    expect(isMissingTableError(null)).toBe(false);
    expect(isMissingTableError("PGRST205")).toBe(false);
  });
});
