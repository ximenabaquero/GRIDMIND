import { describe, expect, it } from "vitest";
import { MAX_SAVED_REVIEWS, REVIEWS_KEY, readSavedReviews, saveReview } from "@/app/features/boss/weekReview/reviewMemory";
import type { WeekReview } from "@/app/features/boss/weekReview/reviewPayload";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const review = (good: string): WeekReview => ({ good, slipped: "Lectura quedó en 1 de 3.", next: "Lee 10 minutos tras el desayuno.", bossLine: "Volveré." });

describe("reviewMemory", () => {
  it("has nothing for a user who saved nothing", () => {
    expect(readSavedReviews(fakeStorage(), "user-1")).toEqual({});
  });

  it("gives back a saved report", () => {
    const storage = fakeStorage();
    expect(saveReview(storage, "user-1", "2026-W51", review("Guitar 4 de 4."))).toBe(true);
    expect(readSavedReviews(storage, "user-1")).toEqual({ "2026-W51": review("Guitar 4 de 4.") });
  });

  it("keeps each user's reports apart", () => {
    const storage = fakeStorage();
    saveReview(storage, "user-1", "2026-W51", review("De la primera."));
    saveReview(storage, "user-2", "2026-W51", review("De la segunda."));
    expect(readSavedReviews(storage, "user-1")["2026-W51"].good).toBe("De la primera.");
    expect(readSavedReviews(storage, "user-2")["2026-W51"].good).toBe("De la segunda.");
  });

  it("keeps only the newest weeks, across a change of year", () => {
    const storage = fakeStorage();
    const weeks = Array.from({ length: MAX_SAVED_REVIEWS + 2 }, (_, i) => (i < 4 ? `2026-W${49 + i}` : `2027-W${String(i - 3).padStart(2, "0")}`));
    for (const weekId of weeks) saveReview(storage, "user-1", weekId, review(weekId));
    const kept = Object.keys(readSavedReviews(storage, "user-1")).sort();
    expect(kept).toHaveLength(MAX_SAVED_REVIEWS);
    expect(kept).toEqual(weeks.slice(2));
  });

  it("reads what is stored as carefully as an answer from outside", () => {
    const storage = fakeStorage({
      [REVIEWS_KEY]: JSON.stringify({
        "user-1": {
          "2026-W51": { good: "  Bien.  ", slipped: "Mal.", next: "Ajusta.", bossLine: 7, extra: "x" },
          "2026-W50": { good: "Sin el resto." },
          "no-es-una-semana": review("x"),
        },
        "user-2": "roto",
      }),
    });
    expect(readSavedReviews(storage, "user-1")).toEqual({ "2026-W51": { good: "Bien.", slipped: "Mal.", next: "Ajusta.", bossLine: "" } });
    expect(readSavedReviews(storage, "user-2")).toEqual({});
  });

  it("survives a store that cannot be parsed", () => {
    const storage = fakeStorage({ [REVIEWS_KEY]: "{esto no es json" });
    expect(readSavedReviews(storage, "user-1")).toEqual({});
    expect(saveReview(storage, "user-1", "2026-W51", review("Otra vez."))).toBe(true);
    expect(readSavedReviews(storage, "user-1")["2026-W51"].good).toBe("Otra vez.");
  });

  it("says so when it cannot write", () => {
    const storage = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
    expect(saveReview(storage, "user-1", "2026-W51", review("x"))).toBe(false);
  });

  it("reads nothing from a storage that throws", () => {
    const storage = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => {} };
    expect(readSavedReviews(storage, "user-1")).toEqual({});
  });
});
