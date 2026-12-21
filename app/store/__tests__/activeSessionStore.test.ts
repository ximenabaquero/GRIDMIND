import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActiveSession } from "@/app/store/activeSessionStore";

const KEY = "gridmind_active_session";
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = new Date("2026-12-21T09:00:00-05:00").getTime(); // Monday of 2026-W52 (Bogotá)
const CELL = { trackId: "guitar", weekId: "2026-W52", dayIndex: 0 };

/** A session of CELL, running since `startedAt`. */
const running = (startedAt: number, extra: Partial<ActiveSession> = {}): ActiveSession => ({
  ...CELL,
  startedAt,
  accumulatedMs: 0,
  isPaused: false,
  metricValue: "",
  firstStartedAt: startedAt,
  notes: "",
  feeling: null,
  ...extra,
});

/** In-memory stand-in for localStorage (the suite runs in Node). */
class MemoryStorage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
}

interface Stored {
  state: { session?: unknown; userId?: unknown; wasAutoPaused?: unknown };
  version: number;
}

/** A fresh copy of the store, hydrated from `stored` as on a page load. The
 *  store hydrates and registers its window/document listeners when its
 *  module is first imported, so the globals are stubbed before that. */
async function load(stored?: Stored) {
  vi.resetModules();
  const storage = new MemoryStorage();
  if (stored) storage.setItem(KEY, JSON.stringify(stored));
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);

  const mod = await import("@/app/store/activeSessionStore");
  return {
    ...mod,
    store: mod.useActiveSessionStore,
    storage,
    win,
    doc,
    /** What is in localStorage now. */
    persisted: () => JSON.parse(storage.getItem(KEY) ?? "null") as Stored | null,
    /** Another tab wrote `value` to the shared storage. */
    otherTabWrites: (value: Stored) => {
      storage.setItem(KEY, JSON.stringify(value));
      win.dispatchEvent(Object.assign(new Event("storage"), { key: KEY }));
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("activeSessionStore: the session belongs to the signed-in user", () => {
  it("a session started after signing in is stored with the user's id", async () => {
    const { store, persisted } = await load();

    store.getState().syncUser("user-a", null);
    store.getState().startSession(CELL);

    expect(store.getState().userId).toBe("user-a");
    expect(persisted()).toMatchObject({ version: 2, state: { userId: "user-a", session: { trackId: "guitar" } } });
  });

  it("keeps the session when the same user is still signed in (tracks loaded or not)", async () => {
    const { store } = await load({ state: { session: running(T0 - 20 * MIN), userId: "user-a" }, version: 2 });
    const session = store.getState().session;

    store.getState().syncUser("user-a", null);
    store.getState().syncUser("user-a", ["guitar"]);

    expect(store.getState().session).toBe(session);
    expect(store.getState().userId).toBe("user-a");
  });

  it("another user signing in clears the previous user's session", async () => {
    const { store, persisted } = await load({
      state: { session: running(T0 - 20 * MIN, { notes: "nota privada" }), userId: "user-a" },
      version: 2,
    });

    // Even if the track id happened to match one of the new user's tracks.
    store.getState().syncUser("user-b", ["guitar"]);

    expect(store.getState().session).toBeNull();
    expect(store.getState().userId).toBe("user-b");
    expect(persisted()?.state).toEqual({ session: null, userId: "user-b", wasAutoPaused: false });
  });

  it("signing out clears the session", async () => {
    const { store, persisted } = await load({ state: { session: running(T0 - 20 * MIN), userId: "user-a" }, version: 2 });

    store.getState().syncUser(null);

    expect(store.getState().session).toBeNull();
    expect(store.getState().userId).toBeNull();
    expect(persisted()?.state).toEqual({ session: null, userId: null, wasAutoPaused: false });
  });

  describe("a session saved before sessions had an owner (v1)", () => {
    const v1 = (): Stored => ({ state: { session: running(T0 - 20 * MIN) }, version: 1 });

    it("is migrated without an owner and kept while the user's tracks aren't loaded", async () => {
      const { store, persisted } = await load(v1());

      expect(store.getState().session).toMatchObject({ trackId: "guitar", isPaused: false });
      expect(store.getState().userId).toBeNull();
      expect(persisted()?.version).toBe(2);

      // Signed in, tracks still loading (or failed to load): nothing is decided yet.
      store.getState().syncUser("user-a", null);
      expect(store.getState().session).toMatchObject({ trackId: "guitar" });
      expect(store.getState().userId).toBeNull();
    });

    it("goes to the signed-in user when its track is one of theirs", async () => {
      const { store, persisted } = await load(v1());

      store.getState().syncUser("user-a", ["gym", "guitar"]);

      expect(store.getState().session).toMatchObject({ trackId: "guitar", isPaused: false });
      expect(store.getState().userId).toBe("user-a");
      expect(persisted()?.state).toMatchObject({ userId: "user-a", session: { trackId: "guitar" } });
    });

    it("is dropped when its track isn't one of the signed-in user's", async () => {
      const { store } = await load(v1());

      store.getState().syncUser("user-a", ["gym"]);

      expect(store.getState().session).toBeNull();
      expect(store.getState().userId).toBe("user-a");
    });

    it("is dropped when nobody is signed in", async () => {
      const { store } = await load(v1());

      store.getState().syncUser(null);

      expect(store.getState().session).toBeNull();
      expect(store.getState().userId).toBeNull();
    });
  });

  it("resolveSessionOwner returns the same state when nothing changes (no write)", async () => {
    const { resolveSessionOwner } = await load();
    const owned = { session: running(T0), userId: "user-a" };
    const unowned = { session: running(T0), userId: null };
    const empty = { session: null, userId: null };

    expect(resolveSessionOwner(owned, "user-a", null)).toBe(owned);
    expect(resolveSessionOwner(unowned, "user-a", null)).toBe(unowned);
    expect(resolveSessionOwner(empty, null, null)).toBe(empty);
  });
});

describe("activeSessionStore: a session left running is paused at 4 h", () => {
  it("a session under 4 h keeps running after a reload and when the page comes back", async () => {
    const startedAt = T0 - (4 * HOUR - 2 * MIN);
    const { store, doc } = await load({ state: { session: running(startedAt), userId: "user-a" }, version: 2 });

    expect(store.getState().session).toMatchObject({ isPaused: false, startedAt });
    expect(store.getState().wasAutoPaused).toBe(false);
    expect(store.getState().getElapsedSeconds()).toBe((4 * HOUR - 2 * MIN) / 1000);

    vi.setSystemTime(T0 + MIN);
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(store.getState().session?.isPaused).toBe(false);
    expect(store.getState().getElapsedSeconds()).toBe((4 * HOUR - MIN) / 1000);
  });

  it("a session forgotten for days is paused at the limit on reload, without counting the days", async () => {
    const { store, persisted, MAX_SESSION_MS } = await load({
      state: { session: running(T0 - 3 * DAY, { accumulatedMs: 10 * MIN }), userId: "user-a" },
      version: 2,
    });
    const recorded = 10 * MIN + MAX_SESSION_MS; // the 10 min before the last resume + 4 h

    expect(MAX_SESSION_MS).toBe(4 * HOUR);
    expect(store.getState().session).toMatchObject({ isPaused: true, startedAt: null, accumulatedMs: recorded });
    expect(store.getState().wasAutoPaused).toBe(true);
    expect(store.getState().getElapsedSeconds()).toBe(recorded / 1000);
    // Written back, so other tabs and the next reload see it paused.
    expect(persisted()?.state).toMatchObject({ session: { isPaused: true, accumulatedMs: recorded }, wasAutoPaused: true });

    // Time no longer counts.
    vi.setSystemTime(T0 + DAY);
    expect(store.getState().getElapsedSeconds()).toBe(recorded / 1000);
  });

  it("a v1 session forgotten for days is paused at the limit too", async () => {
    const { store, MAX_SESSION_MS } = await load({ state: { session: running(T0 - 2 * DAY) }, version: 1 });

    expect(store.getState().session).toMatchObject({ isPaused: true, accumulatedMs: MAX_SESSION_MS });
    expect(store.getState().wasAutoPaused).toBe(true);
    expect(store.getState().userId).toBeNull();
  });

  it("pauses at the limit while the page stays open", async () => {
    const { store, MAX_SESSION_MS } = await load();
    store.getState().syncUser("user-a", null);
    store.getState().startSession(CELL);

    vi.advanceTimersByTime(4 * HOUR - 1000);
    expect(store.getState().session?.isPaused).toBe(false);

    vi.advanceTimersByTime(1000);
    expect(store.getState().session).toMatchObject({ isPaused: true, startedAt: null, accumulatedMs: MAX_SESSION_MS });
    expect(store.getState().wasAutoPaused).toBe(true);
  });

  it("pauses at the limit when the page comes back after hours in the background (timers frozen)", async () => {
    const { store, doc, MAX_SESSION_MS } = await load();
    store.getState().syncUser("user-a", null);
    store.getState().startSession(CELL);

    // The clock moves on, but no timer runs (iOS background, locked screen).
    vi.setSystemTime(T0 + 2 * DAY);
    expect(store.getState().getElapsedSeconds()).toBe(MAX_SESSION_MS / 1000); // never more than the limit

    doc.dispatchEvent(new Event("visibilitychange"));
    expect(store.getState().session).toMatchObject({ isPaused: true, accumulatedMs: MAX_SESSION_MS });
    expect(store.getState().wasAutoPaused).toBe(true);
  });

  it("pauses at the limit a session another tab wrote while it was running", async () => {
    const { store, persisted, otherTabWrites, MAX_SESSION_MS } = await load();
    store.getState().syncUser("user-a", null);

    otherTabWrites({ state: { session: running(T0 - 5 * HOUR), userId: "user-a", wasAutoPaused: false }, version: 2 });

    expect(store.getState().session).toMatchObject({ isPaused: true, accumulatedMs: MAX_SESSION_MS });
    expect(store.getState().wasAutoPaused).toBe(true);
    expect(persisted()?.state).toMatchObject({ session: { isPaused: true }, wasAutoPaused: true });
  });

  it("pausing (or saving) past the limit records the limit and flags it", async () => {
    const { store, getSessionElapsedMs, MAX_SESSION_MS } = await load();
    store.getState().syncUser("user-a", null);
    store.getState().startSession(CELL);

    vi.setSystemTime(T0 + 10 * HOUR);
    expect(getSessionElapsedMs(store.getState().session!, Date.now())).toBe(MAX_SESSION_MS);
    store.getState().pauseSession();

    expect(store.getState().session).toMatchObject({ isPaused: true, accumulatedMs: MAX_SESSION_MS });
    expect(store.getState().wasAutoPaused).toBe(true);
  });

  it("a pause before the limit isn't flagged", async () => {
    const { store } = await load();
    store.getState().syncUser("user-a", null);
    store.getState().startSession(CELL);

    vi.advanceTimersByTime(30 * MIN);
    store.getState().pauseSession();

    expect(store.getState().session).toMatchObject({ isPaused: true, accumulatedMs: 30 * MIN });
    expect(store.getState().wasAutoPaused).toBe(false);
  });

  it("the flag clears when acknowledged, on resume (a new 4 h run) and when the session ends", async () => {
    const forgotten = (): Stored => ({ state: { session: running(T0 - DAY), userId: "user-a" }, version: 2 });

    const acknowledged = await load(forgotten());
    expect(acknowledged.store.getState().wasAutoPaused).toBe(true);
    acknowledged.store.getState().acknowledgeAutoPause();
    expect(acknowledged.store.getState().wasAutoPaused).toBe(false);
    expect(acknowledged.store.getState().session?.isPaused).toBe(true);

    const resumed = await load(forgotten());
    resumed.store.getState().resumeSession();
    expect(resumed.store.getState().wasAutoPaused).toBe(false);
    expect(resumed.store.getState().session).toMatchObject({ isPaused: false, startedAt: T0 });
    vi.advanceTimersByTime(4 * HOUR);
    expect(resumed.store.getState().session).toMatchObject({ isPaused: true, accumulatedMs: 2 * resumed.MAX_SESSION_MS });
    expect(resumed.store.getState().wasAutoPaused).toBe(true);

    const cleared = await load(forgotten());
    cleared.store.getState().clearSession();
    expect(cleared.store.getState().wasAutoPaused).toBe(false);
  });
});
