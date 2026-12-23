import { describe, expect, it } from "vitest";
import { SAME_GESTURE_MS, mayToggle } from "@/app/features/today-panel/toggleGuard";

describe("mayToggle", () => {
  it("lets a click through, and not the second one of a double click", () => {
    expect(mayToggle(1_000)).toBe(true);
    expect(mayToggle(1_000 + SAME_GESTURE_MS - 1)).toBe(false);
    // A third one, still part of it.
    expect(mayToggle(1_000 + SAME_GESTURE_MS - 1)).toBe(false);
  });

  it("lets the next click through once the gesture is over", () => {
    expect(mayToggle(5_000)).toBe(true);
    expect(mayToggle(5_000 + SAME_GESTURE_MS)).toBe(true);
    // Counted from the last one that went through, not from one that was ignored.
    expect(mayToggle(5_000 + SAME_GESTURE_MS + 100)).toBe(false);
    expect(mayToggle(5_000 + 2 * SAME_GESTURE_MS)).toBe(true);
  });
});
