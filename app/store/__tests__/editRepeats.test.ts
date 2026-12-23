import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RepeatRule, Track } from "@/app/lib/types";

// The store talks to Supabase only through this module: replace it.
vi.mock("@/app/db/queries/tracks", () => ({
  getActiveTracks: vi.fn(),
  createTrack: vi.fn(),
  updateTrack: vi.fn(),
  archiveTrack: vi.fn(),
  seedDefaultTracks: vi.fn(),
  reorderTracks: vi.fn(),
}));

const rule = (id: string, text = id): RepeatRule => ({ id, text, days: [0, 1, 2, 3, 4], start: "2026-12-21" });

const track = (id: string, repeats?: RepeatRule[]): Track => ({
  id,
  name: id,
  color: "#8B5CF6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: {
    kind: "task-based",
    reflectionLevel: "none",
    reflectionFields: {},
    taskMode: { mustHaveItems: true },
    ...(repeats ? { repeats } : {}),
  },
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

/** Lets a save that was asked for reach the server. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A fresh copy of the store: it keeps the saves on their way in its module. */
async function setup(tracks: Track[] = [track("uni"), track("gym", [rule("g1")])]) {
  vi.resetModules();
  vi.clearAllMocks();
  const queries = await import("@/app/db/queries/tracks");
  const { useTrackStore } = await import("@/app/store/trackStore");
  useTrackStore.setState({ tracks, status: "ready", loaded: true });
  const save = vi.mocked(queries.updateTrack).mockReset();
  const rulesOf = (id: string) =>
    useTrackStore
      .getState()
      .tracks.find((t) => t.id === id)
      ?.config.repeats?.map((r) => r.id)
      .join(",") ?? "";
  const add = (trackId: string, id: string) =>
    useTrackStore.getState().editRepeats(trackId, (rules) => [...rules, rule(id)]);
  /** The rules each save sent, in order. */
  const sent = () => save.mock.calls.map(([, data]) => data.config?.repeats?.map((r) => r.id).join(",") ?? "");
  return { save, rulesOf, add, sent, useTrackStore };
}

describe("trackStore.editRepeats", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the new rules at once and saves the whole config of that track", async () => {
    const { save, rulesOf, add, useTrackStore } = await setup();
    const answer = deferred();
    save.mockReturnValueOnce(answer.promise);

    const saving = add("uni", "a");
    expect(rulesOf("uni")).toBe("a");
    expect(rulesOf("gym")).toBe("g1");
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("uni", { config: useTrackStore.getState().tracks[0].config });
    expect(save.mock.calls[0][1].config).toMatchObject({ taskMode: { mustHaveItems: true }, repeats: [rule("a")] });

    answer.resolve();
    await saving;
    expect(rulesOf("uni")).toBe("a");
  });

  it("does nothing when the change returns the rules it got", async () => {
    const { save, useTrackStore } = await setup();
    const before = useTrackStore.getState().tracks;
    await useTrackStore.getState().editRepeats("gym", (rules) => rules);
    await useTrackStore.getState().editRepeats("uni", (rules) => rules);
    await useTrackStore.getState().editRepeats("nope", () => [rule("x")]);
    expect(save).not.toHaveBeenCalled();
    expect(useTrackStore.getState().tracks).toBe(before);
  });

  it("leaves a config without rules when the last one goes", async () => {
    const { save, useTrackStore } = await setup();
    save.mockResolvedValue(undefined);
    await useTrackStore.getState().editRepeats("gym", () => []);
    expect("repeats" in useTrackStore.getState().tracks[1].config).toBe(false);
    expect("repeats" in save.mock.calls[0][1].config!).toBe(false);
  });

  it("saves one change at a time, and of the ones that wait only the newest", async () => {
    const { save, rulesOf, add, sent } = await setup();
    const first = deferred();
    save.mockReturnValueOnce(first.promise).mockResolvedValue(undefined);

    const a = add("uni", "a");
    await tick();
    const waiting = [add("uni", "b"), add("uni", "c")];
    expect(rulesOf("uni")).toBe("a,b,c");
    await tick();
    expect(sent()).toEqual(["a"]);

    first.resolve();
    await Promise.all([a, ...waiting]);
    // "b" was never sent by itself: the save of "c" had it.
    expect(sent()).toEqual(["a", "a,b,c"]);
    expect(rulesOf("uni")).toBe("a,b,c");
  });

  it("saves together the changes made in the same breath", async () => {
    const { save, rulesOf, add, sent } = await setup();
    save.mockResolvedValue(undefined);
    await Promise.all([add("uni", "a"), add("uni", "b")]);
    expect(sent()).toEqual(["a,b"]);
    expect(rulesOf("uni")).toBe("a,b");
  });

  it("saves each track on its own", async () => {
    const { save, add, sent } = await setup();
    const slow = deferred();
    save.mockReturnValueOnce(slow.promise).mockResolvedValue(undefined);
    const uni = add("uni", "a");
    await add("gym", "g2");
    expect(sent()).toEqual(["a", "g1,g2"]);
    slow.resolve();
    await uni;
  });

  it("goes back to the last saved rules and rejects when the save fails", async () => {
    const { save, rulesOf, add } = await setup();
    save.mockRejectedValueOnce(OFFLINE);
    await expect(add("gym", "g2")).rejects.toBe(OFFLINE);
    expect(rulesOf("gym")).toBe("g1");
  });

  it("goes back to what the last good save stored, not further", async () => {
    const { save, rulesOf, add } = await setup();
    const first = deferred();
    save.mockReturnValueOnce(first.promise).mockRejectedValueOnce(OFFLINE);

    const a = add("uni", "a");
    await tick();
    const b = add("uni", "b");
    first.resolve();
    await a;
    await expect(b).rejects.toBe(OFFLINE);
    expect(rulesOf("uni")).toBe("a");
  });

  it("a failure that a newer change supersedes doesn't reject: the newer one saves them all", async () => {
    const { save, rulesOf, add, sent } = await setup();
    const first = deferred();
    save.mockReturnValueOnce(first.promise).mockResolvedValue(undefined);

    const a = add("uni", "a");
    await tick();
    const b = add("uni", "b");
    first.reject(OFFLINE);
    await expect(a).resolves.toBeUndefined();
    await b;
    expect(sent()).toEqual(["a", "a,b"]);
    expect(rulesOf("uni")).toBe("a,b");
  });

  it("can change the rules again after a failure", async () => {
    const { save, rulesOf, add, sent } = await setup();
    save.mockRejectedValueOnce(OFFLINE).mockResolvedValue(undefined);
    await expect(add("uni", "a")).rejects.toBe(OFFLINE);
    await add("uni", "b");
    expect(sent()).toEqual(["a", "b"]);
    expect(rulesOf("uni")).toBe("b");
  });
});
