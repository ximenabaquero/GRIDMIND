"use client";
import { create } from "zustand";
import type { Track, Cell, BossResultData } from "@/app/lib/types";
import { useActiveSessionStore, hasRecordedTime, isSessionFor } from "@/app/store/activeSessionStore";

type ActiveModal =
  | { kind: "activity"; track: Track; cell: Cell }
  | { kind: "addTrack" }
  | { kind: "editTrack"; track: Track }
  | { kind: "trackTasks"; track: Track; weekId: string }
  | { kind: "bossResult"; data: BossResultData }
  | { kind: "scanTasks" }
  | null;

interface UIState {
  modal: ActiveModal;
  /** The activity modal is asking whether to keep or discard its session before closing. */
  closeConfirm: boolean;
  /** The modal is saving something the user has to see the result of: the
   *  dismiss gestures wait until it ends (ScanTasksModal). */
  closeLocked: boolean;
  openActivityModal: (track: Track, cell: Cell) => void;
  openAddTrackModal: () => void;
  openEditTrackModal: (track: Track) => void;
  openTrackTasksModal: (track: Track, weekId: string) => void;
  openBossResultModal: (data: BossResultData) => void;
  openScanTasksModal: () => void;
  /** Closes the modal right away. */
  closeModal: () => void;
  /** What every dismiss gesture calls (Esc, backdrop, ✕, swipe down): closes
   *  the modal, unless the activity modal has a session with time recorded,
   *  which asks for confirmation first. While that confirmation is shown, a
   *  dismiss gesture backs out of it instead. */
  requestCloseModal: () => void;
  cancelCloseConfirm: () => void;
  setCloseLocked: (locked: boolean) => void;
}

export const useUIStore = create<UIState>((set, get) => ({
  modal: null,
  closeConfirm: false,
  closeLocked: false,
  openActivityModal: (track, cell) =>
    set({ modal: { kind: "activity", track, cell }, closeConfirm: false }),
  openAddTrackModal: () => set({ modal: { kind: "addTrack" }, closeConfirm: false }),
  openEditTrackModal: (track) => set({ modal: { kind: "editTrack", track }, closeConfirm: false }),
  openTrackTasksModal: (track, weekId) =>
    set({ modal: { kind: "trackTasks", track, weekId }, closeConfirm: false }),
  openBossResultModal: (data) => set({ modal: { kind: "bossResult", data }, closeConfirm: false }),
  openScanTasksModal: () => set({ modal: { kind: "scanTasks" }, closeConfirm: false }),
  closeModal: () => set({ modal: null, closeConfirm: false, closeLocked: false }),
  requestCloseModal: () => {
    const { modal, closeConfirm, closeLocked } = get();
    if (closeLocked) return;
    if (closeConfirm) {
      set({ closeConfirm: false });
      return;
    }
    const session = useActiveSessionStore.getState().session;
    if (modal?.kind === "activity" && isSessionFor(session, modal.cell) && hasRecordedTime(session)) {
      set({ closeConfirm: true });
      return;
    }
    get().closeModal();
  },
  cancelCloseConfirm: () => set({ closeConfirm: false }),
  setCloseLocked: (locked) => set({ closeLocked: locked }),
}));
