import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@/app/lib/types";

// The store talks to Supabase only through this module: replace it.
vi.mock("@/app/db/queries/tracks", () => ({
  getActiveTracks: vi.fn(),
  createTrack: vi.fn(),
  updateTrack: vi.fn(),
  archiveTrack: vi.fn(),
  seedDefaultTracks: vi.fn(),
  reorderTracks: vi.fn(),
}));

const track = (id: string): Track => ({
  id,
  name: id,
  color: "#8B5CF6",
  icon: "🎯",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
});

/** A promise settled by hand, to choose when each save answers. */
function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const OFFLINE = new Error("offline");

/** A fresh copy of the store, with tracks a, b and c: it keeps the reorders in its module. */
async function setup() {
  vi.resetModules();
  vi.clearAllMocks();
  const queries = await import("@/app/db/queries/tracks");
  const { useTrackStore } = await import("@/app/store/trackStore");
  useTrackStore.setState({ tracks: [track("a"), track("b"), track("c")], status: "ready", loaded: true });
  const save = vi.mocked(queries.reorderTracks);
  const order = () => useTrackStore.getState().tracks.map((t) => t.id).join("");
  const { reorder } = useTrackStore.getState();
  return { save, order, reorder, useTrackStore, queries };
}

describe("trackStore.reorder", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the new order at once and keeps it when it is saved", async () => {
    const { save, order, reorder } = await setup();
    const request = deferred();
    save.mockReturnValueOnce(request.promise);

    const done = reorder(["c", "a", "b"]);
    expect(order()).toBe("cab");

    request.resolve();
    await done;
    expect(order()).toBe("cab");
    expect(save).toHaveBeenCalledExactlyOnceWith(["c", "a", "b"]);
  });

  it("goes back to the previous order when the save fails, and rejects", async () => {
    const { save, order, reorder, useTrackStore } = await setup();
    save.mockRejectedValueOnce(OFFLINE);
    const before = useTrackStore.getState().tracks;

    const done = reorder(["c", "a", "b"]);
    expect(order()).toBe("cab");

    // The rejection is what makes WeeklyGrid show the error toast.
    await expect(done).rejects.toBe(OFFLINE);
    expect(order()).toBe("abc");
    // A new array: it is what tells WeeklyGrid to drop the order it was showing.
    expect(useTrackStore.getState().tracks).not.toBe(before);
  });

  it("goes back to the last saved order, not to the first one", async () => {
    const { save, order, reorder } = await setup();
    save.mockResolvedValueOnce(undefined);
    await reorder(["b", "a", "c"]);

    save.mockRejectedValueOnce(OFFLINE);
    await expect(reorder(["b", "c", "a"])).rejects.toBe(OFFLINE);
    expect(order()).toBe("bac");
  });

  it("saves one order at a time and skips the ones already replaced", async () => {
    const { save, order, reorder } = await setup();
    const first = deferred();
    save.mockReturnValueOnce(first.promise).mockResolvedValue(undefined);

    const saving = reorder(["b", "a", "c"]);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const replaced = reorder(["b", "c", "a"]);
    const latest = reorder(["c", "b", "a"]);
    expect(save).toHaveBeenCalledTimes(1);
    first.resolve();
    await Promise.all([saving, replaced, latest]);

    expect(save.mock.calls.map(([ids]) => ids.join(""))).toEqual(["bac", "cba"]);
    expect(order()).toBe("cba");
  });

  it("a failure doesn't undo a newer order that does get saved", async () => {
    const { save, order, reorder } = await setup();
    const first = deferred();
    save.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);

    const older = reorder(["b", "a", "c"]);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const newer = reorder(["c", "b", "a"]);
    first.reject(OFFLINE);

    await expect(older).resolves.toBeUndefined();
    await expect(newer).resolves.toBeUndefined();
    expect(order()).toBe("cba");
  });

  it("if both fail, goes back to the order from before the first one", async () => {
    const { save, order, reorder } = await setup();
    const first = deferred();
    save.mockReturnValueOnce(first.promise).mockRejectedValueOnce(OFFLINE);

    const older = reorder(["b", "a", "c"]);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const newer = reorder(["c", "b", "a"]);
    first.reject(OFFLINE);

    await expect(older).resolves.toBeUndefined();
    await expect(newer).rejects.toBe(OFFLINE);
    expect(order()).toBe("abc");
  });

  it("keeps the tracks added or archived while the order was being saved", async () => {
    const { save, order, reorder, useTrackStore, queries } = await setup();
    const request = deferred();
    save.mockReturnValueOnce(request.promise);
    vi.mocked(queries.createTrack).mockResolvedValueOnce(track("d"));

    const done = reorder(["c", "a", "b"]);
    await useTrackStore.getState().addTrack(track("d"));
    await useTrackStore.getState().removeTrack("a");
    request.reject(OFFLINE);

    await expect(done).rejects.toBe(OFFLINE);
    expect(order()).toBe("bcd");
  });
});
