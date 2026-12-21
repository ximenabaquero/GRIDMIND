import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTrack } from "@/app/db/queries/tracks";
import { supabase } from "@/app/lib/supabase";
import type { Track } from "@/app/lib/types";

// The real client is created at import time from NEXT_PUBLIC_* env vars: stub
// the two calls createTrack makes (count the tracks, insert the new one).
const insert = vi.fn();
const countResult = vi.fn();
vi.mock("@/app/lib/supabase", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/app/db/queries/_auth", () => ({ getUserId: vi.fn(async () => "user-1") }));

const from = supabase.from as unknown as ReturnType<typeof vi.fn>;
const NEW_TRACK: Omit<Track, "id" | "createdAt" | "order"> = {
  name: "Leer",
  color: "#F59E0B",
  icon: "📚",
  weeklyTarget: 5,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
};

describe("createTrack", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    from.mockImplementation(() => ({
      select: () => ({ eq: countResult }),
      insert,
    }));
    insert.mockResolvedValue({ error: null });
  });

  it("puts the new track after the existing ones", async () => {
    countResult.mockResolvedValue({ count: 3, error: null });
    const track = await createTrack(NEW_TRACK);
    expect(track.order).toBe(3);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("fails without inserting when the count query fails", async () => {
    const failure = { message: "network down", code: "" };
    countResult.mockResolvedValue({ count: null, error: failure });
    await expect(createTrack(NEW_TRACK)).rejects.toBe(failure);
    expect(insert).not.toHaveBeenCalled();
  });
});
