import { describe, expect, it } from "vitest";
import { getMonthStatus, type SettledLoad } from "../monthStatus";

const december = { monthKey: "2026-11", attempt: 0 };
const withTracks = { hasTracks: true, status: "ready" } as const;
const settled = (load: Partial<SettledLoad> = {}): SettledLoad => ({ ...december, failed: false, ...load });

describe("getMonthStatus", () => {
  it("is not ready until the month's own load finishes", () => {
    expect(getMonthStatus(december, null, withTracks)).toEqual({ loading: true, failed: false, ready: false });
    expect(getMonthStatus(december, settled(), withTracks)).toEqual({ loading: false, failed: false, ready: true });
  });

  it("is not ready with the result of another month", () => {
    const other = settled({ monthKey: "2026-10" });
    expect(getMonthStatus(december, other, withTracks)).toEqual({ loading: true, failed: false, ready: false });
    // The failure of a month the user already left isn't this month's.
    expect(getMonthStatus(december, { ...other, failed: true }, withTracks).failed).toBe(false);
  });

  it("is never ready after a failure, nor while it is being retried", () => {
    const failure = settled({ failed: true });
    expect(getMonthStatus(december, failure, withTracks)).toEqual({ loading: false, failed: true, ready: false });
    const retrying = { ...december, attempt: 1 };
    expect(getMonthStatus(retrying, failure, withTracks)).toEqual({ loading: true, failed: true, ready: false });
    expect(getMonthStatus(retrying, settled({ attempt: 1 }), withTracks).ready).toBe(true);
  });

  it("waits for the tracks: without them the month hasn't been requested", () => {
    const status = (s: "idle" | "loading" | "error" | "ready") =>
      getMonthStatus(december, null, { hasTracks: false, status: s });
    expect(status("idle")).toEqual({ loading: true, failed: false, ready: false });
    expect(status("loading")).toEqual({ loading: true, failed: false, ready: false });
    expect(status("error")).toEqual({ loading: false, failed: false, ready: false });
    // A user without tracks has nothing to load.
    expect(status("ready")).toEqual({ loading: false, failed: false, ready: true });
  });
});
