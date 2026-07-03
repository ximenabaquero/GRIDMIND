"use client";
import { create } from "zustand";
import type { Track, Cell, BossResultData } from "@/app/lib/types";

type ActiveModal =
  | { kind: "activity"; track: Track; cell: Cell }
  | { kind: "addTrack" }
  | { kind: "editTrack"; track: Track }
  | { kind: "trackTasks"; track: Track; weekId: string }
  | { kind: "bossResult"; data: BossResultData }
  | null;

interface UIState {
  modal: ActiveModal;
  openActivityModal: (track: Track, cell: Cell) => void;
  openAddTrackModal: () => void;
  openEditTrackModal: (track: Track) => void;
  openTrackTasksModal: (track: Track, weekId: string) => void;
  openBossResultModal: (data: BossResultData) => void;
  closeModal: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  modal: null,
  openActivityModal: (track, cell) =>
    set({ modal: { kind: "activity", track, cell } }),
  openAddTrackModal: () => set({ modal: { kind: "addTrack" } }),
  openEditTrackModal: (track) => set({ modal: { kind: "editTrack", track } }),
  openTrackTasksModal: (track, weekId) =>
    set({ modal: { kind: "trackTasks", track, weekId } }),
  openBossResultModal: (data) => set({ modal: { kind: "bossResult", data } }),
  closeModal: () => set({ modal: null }),
}));
