"use client";
import { create } from "zustand";
import type { Track } from "@/app/lib/types";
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
  reorder: (ids: string[]) => Promise<void>;
}

// The load in flight, shared by concurrent load() calls (React Strict Mode runs the
// mount effect twice, several components may ask at once): one request, one result.
let inFlight: Promise<void> | null = null;
// The error toast of the last failed load: a successful retry takes it down.
let errorToastId: string | null = null;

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

  reorder: async (ids) => {
    await reorderTracks(ids);
    set((s) => ({
      tracks: ids
        .map((id) => s.tracks.find((t) => t.id === id)!)
        .filter(Boolean),
    }));
  },
}));
