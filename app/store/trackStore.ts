"use client";
import { create } from "zustand";
import type { RepeatRule, Track } from "@/app/lib/types";
import { withRepeats } from "@/app/lib/repeats";
import {
  getActiveTracks,
  createTrack,
  updateTrack,
  archiveTrack,
  seedDefaultTracks,
  reorderTracks,
} from "@/app/db/queries/tracks";
import { toast } from "@/app/store/toastStore";

/** idle → loading → ready | error; from error, retry() goes back to loading. */
export type TrackLoadStatus = "idle" | "loading" | "ready" | "error";

export const TRACKS_LOAD_ERROR = "No se pudieron cargar tus tracks. Revisa tu conexión.";

interface TrackState {
  tracks: Track[];
  status: TrackLoadStatus;
  /** Human message of the last failed load. Kept while a retry is in flight (so the
   *  error notice can show "Reintentando…"), cleared once a load succeeds. */
  error: string | null;
  /** Compatibility flag: always `status === "ready"`. */
  loaded: boolean;
  /** Loads the tracks once (seeding the defaults for a new user). Only starts from
   *  "idle", or from any state with `force`. Concurrent calls share the request in
   *  flight. Never rejects: failures end in status "error" (plus a toast). */
  load: (options?: { force?: boolean }) => Promise<void>;
  /** `load({ force: true })`: what the "Reintentar" button calls. */
  retry: () => Promise<void>;
  addTrack: (data: Omit<Track, "id" | "createdAt" | "order">) => Promise<Track>;
  editTrack: (id: string, data: Partial<Omit<Track, "id" | "createdAt">>) => Promise<void>;
  removeTrack: (id: string) => Promise<void>;
  /** Shows the new order at once and saves it. If the save fails, the tracks go back to
   *  the last saved order and it rejects. A failure that a newer reorder supersedes
   *  doesn't reject: the newer one saves the whole order again. */
  reorder: (ids: string[]) => Promise<void>;
  /** Changes the tasks "en bucle" of a track (TrackConfig.repeats). The new rules show at
   *  once and are saved after the changes before them; a `change` that returns the rules it
   *  got does nothing. If the save fails, the rules go back to the last saved ones and it
   *  rejects. A failure that a newer change supersedes doesn't reject: the newer one saves
   *  them all. */
  editRepeats: (id: string, change: (repeats: readonly RepeatRule[]) => readonly RepeatRule[]) => Promise<void>;
}

// The load in flight, shared by concurrent load() calls (React Strict Mode runs the
// mount effect twice, several components may ask at once): one request, one result.
let inFlight: Promise<void> | null = null;
// The error toast of the last failed load: a successful retry takes it down.
let errorToastId: string | null = null;

// Reorders are saved one at a time: each one writes the position of every track, so two at
// once could leave a mix of both orders. The latest call is the only one that counts.
let reorderQueue: Promise<void> = Promise.resolve();
let lastReorder = 0;
// The order to go back to while reorders are being saved: the last one that was saved.
let savedOrder: string[] | null = null;

// The rules of a track are saved whole, inside its config. So one save at a time per track,
// and of the changes that wait only the newest is sent: it has the others.
interface RepeatSaves {
  queue: Promise<void>;
  last: number;
  /** The rules as last saved, while changes are on their way. */
  saved?: { repeats: RepeatRule[] | undefined };
}
const repeatSaves = new Map<string, RepeatSaves>();
const NO_REPEATS: readonly RepeatRule[] = [];

/** The tracks in the order of `ids`. A track that isn't in it (added meanwhile) goes last. */
function sortByIds(tracks: Track[], ids: string[]): Track[] {
  const position = new Map(ids.map((id, i) => [id, i]));
  const positionOf = (t: Track) => position.get(t.id) ?? ids.length;
  return [...tracks].sort((a, b) => positionOf(a) - positionOf(b));
}

export const useTrackStore = create<TrackState>((set, get) => ({
  tracks: [],
  status: "idle",
  error: null,
  loaded: false,

  load: (options) => {
    if (inFlight) return inFlight;
    if (!options?.force && get().status !== "idle") return Promise.resolve();

    set({ status: "loading", loaded: false });
    inFlight = (async () => {
      try {
        await seedDefaultTracks();
        const tracks = await getActiveTracks();
        set({ tracks, status: "ready", loaded: true, error: null });
        if (errorToastId) toast.dismiss(errorToastId);
        errorToastId = null;
      } catch (err) {
        console.error("[trackStore] Failed to load tracks:", err);
        set({ status: "error", loaded: false, error: TRACKS_LOAD_ERROR });
        errorToastId = toast.error(TRACKS_LOAD_ERROR);
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  },

  retry: () => get().load({ force: true }),

  addTrack: async (data) => {
    const track = await createTrack(data);
    set((s) => ({ tracks: [...s.tracks, track] }));
    return track;
  },

  editTrack: async (id, data) => {
    await updateTrack(id, data);
    set((s) => ({
      tracks: s.tracks.map((t) => (t.id === id ? { ...t, ...data } : t)),
    }));
  },

  removeTrack: async (id) => {
    await archiveTrack(id);
    set((s) => ({ tracks: s.tracks.filter((t) => t.id !== id) }));
  },

  reorder: (ids) => {
    const request = ++lastReorder;
    savedOrder ??= get().tracks.map((t) => t.id);
    set((s) => ({ tracks: sortByIds(s.tracks, ids) }));

    const save = reorderQueue.then(async () => {
      if (request !== lastReorder) return; // a newer order is waiting: save only that one
      try {
        await reorderTracks(ids);
        savedOrder = ids;
      } catch (err) {
        if (request !== lastReorder) {
          console.error("[trackStore] Failed to save an order already replaced:", err);
          return;
        }
        const previous = savedOrder ?? [];
        set((s) => ({ tracks: sortByIds(s.tracks, previous) }));
        throw err;
      } finally {
        if (request === lastReorder) savedOrder = null;
      }
    });
    reorderQueue = save.catch(() => {});
    return save;
  },

  editRepeats: (id, change) => {
    const track = get().tracks.find((t) => t.id === id);
    if (!track) return Promise.resolve();
    const current = track.config.repeats ?? NO_REPEATS;
    const repeats = change(current);
    if (repeats === current) return Promise.resolve();

    const saves = repeatSaves.get(id) ?? { queue: Promise.resolve(), last: 0 };
    repeatSaves.set(id, saves);
    const request = ++saves.last;
    saves.saved ??= { repeats: track.config.repeats };
    const show = (rules: readonly RepeatRule[] | undefined) =>
      set((s) => ({
        tracks: s.tracks.map((t) => (t.id === id ? { ...t, config: withRepeats(t.config, rules) } : t)),
      }));
    show(repeats);

    const save = saves.queue.then(async () => {
      if (request !== saves.last) return; // a newer change is waiting: it has this one too
      const config = get().tracks.find((t) => t.id === id)?.config;
      if (!config) return; // archived meanwhile
      try {
        await updateTrack(id, { config });
        saves.saved = request === saves.last ? undefined : { repeats: config.repeats };
      } catch (err) {
        if (request !== saves.last) {
          console.error("[trackStore] Failed to save rules already replaced:", err);
          return;
        }
        show(saves.saved?.repeats);
        saves.saved = undefined;
        throw err;
      }
    });
    saves.queue = save.catch(() => {});
    return save;
  },
}));
