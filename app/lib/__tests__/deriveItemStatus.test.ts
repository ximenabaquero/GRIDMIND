import { describe, expect, it, vi } from "vitest";
import { deriveItemStatus } from "@/app/db/queries/cells";
import type { CellStatus, Item } from "@/app/lib/types";

// cells.ts imports the Supabase client, which app/lib/supabase.ts creates at import time
// from NEXT_PUBLIC_* env vars. deriveItemStatus is pure, so replace the client with a stub
// (vi.mock is hoisted above the imports).
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const item = (id: string, done: boolean): Item => ({ id, text: `item ${id}`, done });

const ALL_STATUSES: CellStatus[] = ["empty", "in-progress", "done", "ghost"];

describe("deriveItemStatus", () => {
  describe("no items", () => {
    it.each(["empty", "in-progress", "done"] as const)("%s → empty", (prev) => {
      expect(deriveItemStatus([], prev)).toBe("empty");
    });

    it("a ghost cell stays ghost", () => {
      expect(deriveItemStatus([], "ghost")).toBe("ghost");
    });
  });

  describe("items, none done", () => {
    it.each(ALL_STATUSES)("previous %s → empty", (prev) => {
      expect(deriveItemStatus([item("a", false), item("b", false)], prev)).toBe("empty");
    });
  });

  describe("some items done (partial)", () => {
    it.each(ALL_STATUSES)("previous %s → in-progress", (prev) => {
      expect(deriveItemStatus([item("a", true), item("b", false), item("c", false)], prev)).toBe(
        "in-progress"
      );
    });

    it("drops a done cell back to in-progress when an item is unchecked", () => {
      expect(deriveItemStatus([item("a", true), item("b", false)], "done")).toBe("in-progress");
    });
  });

  describe("all items done", () => {
    it.each(ALL_STATUSES)("previous %s → done", (prev) => {
      expect(deriveItemStatus([item("a", true), item("b", true)], prev)).toBe("done");
    });

    it("a single done item is enough", () => {
      expect(deriveItemStatus([item("a", true)], "empty")).toBe("done");
    });
  });
});
