import { beforeEach, describe, expect, it, vi } from "vitest";

type Answer = { data: unknown; error: unknown };
const calls: { method: string; args: unknown[] }[] = [];
let answers: Answer[] = [];

function builder() {
  const self: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ["select", "eq", "in", "gte", "lte", "order"]) {
    self[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return self;
    };
  }
  self.range = (...args: unknown[]) => {
    calls.push({ method: "range", args });
    return Promise.resolve(answers.shift() ?? { data: [], error: null });
  };
  return self;
}

vi.mock("@/app/lib/supabase", () => ({
  supabase: {
    from: (table: string) => {
      calls.push({ method: "from", args: [table] });
      return builder();
    },
    auth: { getSession: async () => ({ data: { session: { user: { id: "user-1" } } }, error: null }) },
  },
}));

import { getDoneDaysBetween } from "@/app/db/queries/weekReview";

const row = (track_id: string, week_id: string, day_index: number) => ({ track_id, week_id, day_index });
const argsOf = (method: string) => calls.filter((c) => c.method === method).map((c) => c.args);

beforeEach(() => {
  calls.length = 0;
  answers = [];
});

describe("getDoneDaysBetween", () => {
  it("asks nothing without tracks", async () => {
    await expect(getDoneDaysBetween([], "2026-W40", "2026-W51")).resolves.toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("reads only done cells of this user, these tracks and these weeks, and only three columns", async () => {
    answers = [{ data: [row("guitar", "2026-W51", 0), row("gym", "2026-W50", 6)], error: null }];
    const days = await getDoneDaysBetween(["guitar", "gym"], "2026-W40", "2026-W51");
    expect(days).toEqual([
      { trackId: "guitar", weekId: "2026-W51", dayIndex: 0 },
      { trackId: "gym", weekId: "2026-W50", dayIndex: 6 },
    ]);
    expect(argsOf("from")).toEqual([["cells"]]);
    expect(argsOf("select")).toEqual([["track_id,week_id,day_index"]]);
    expect(argsOf("eq")).toEqual([["user_id", "user-1"], ["status", "done"]]);
    expect(argsOf("in")).toEqual([["track_id", ["guitar", "gym"]]]);
    expect(argsOf("gte")).toEqual([["week_id", "2026-W40"]]);
    expect(argsOf("lte")).toEqual([["week_id", "2026-W51"]]);
  });

  it("reads a long history in pages", async () => {
    const page = Array.from({ length: 1000 }, (_, i) => row("guitar", "2026-W51", i % 7));
    answers = [{ data: page, error: null }, { data: [row("guitar", "2026-W50", 1)], error: null }];
    const days = await getDoneDaysBetween(["guitar"], "2026-W40", "2026-W51");
    expect(days).toHaveLength(1001);
    expect(argsOf("range")).toEqual([[0, 999], [1000, 1999]]);
  });

  it("throws what the database answers", async () => {
    answers = [{ data: null, error: { code: "XX000", message: "boom" } }];
    await expect(getDoneDaysBetween(["guitar"], "2026-W40", "2026-W51")).rejects.toMatchObject({ message: "boom" });
  });
});
