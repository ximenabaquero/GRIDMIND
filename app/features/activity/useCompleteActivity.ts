"use client";
import { useEffect, useRef, useState } from "react";
import type { Cell, Item, Reflection, Session, Track, TrackConfig } from "@/app/lib/types";
import { useGridStore } from "@/app/store/gridStore";
import { useUIStore } from "@/app/store/uiStore";
import {
  buildReflection,
  getCompletionBlocker,
  EMPTY_DRAFT,
  type Feeling,
  type ReflectionDraft,
  type SessionTimer,
} from "./activityLogic";

/** Exactly what a save sends, kept so "Reintentar" re-sends the same data. */
type SavePayload =
  | { kind: "task"; items: Item[]; reflection?: Reflection }
  | { kind: "items"; items: Item[] } // checklist saved without completing (done rule)
  | { kind: "session"; session: Session; reflection?: Reflection };

/** What the last successful save was. "progress": the checklist only, the day isn't
 *  completed. "cleared": the checklist left without tasks, the day is empty again. */
export type SavedKind = "activity" | "progress" | "cleared";

/** "idle" until a save ends: then "saved", or "error" (kept for a retry). */
export type SaveResult = "idle" | "saved" | "error";

/** The saved view closes the modal by itself after this long. */
const AUTO_CLOSE_MS = 3000;

interface CompleteActivityOptions {
  track: Track;
  cell: Cell;
  config: TrackConfig;
  timer: SessionTimer;
  /** The checklist as edited in the modal (task tracks). */
  items: Item[];
}

/** Saving an activity: the reflection draft, validation, the save itself, the
 *  human error with its retry (B9) and the auto-close once saved. */
export function useCompleteActivity({ track, cell, config, timer, items }: CompleteActivityOptions) {
  const isTaskBased = config.kind === "task-based";
  const completeTaskCell = useGridStore((s) => s.completeTaskCell);
  const completeSessionCell = useGridStore((s) => s.completeSessionCell);
  const saveTasks = useGridStore((s) => s.saveTasks);
  // The cell as stored now: the `cell` prop is a snapshot taken when the
  // modal opened, so after a save ("Añadir más") its reflection is stale.
  const storedReflection = useGridStore((s) => s.cells[cell.id]?.reflection);
  const closeModal = useUIStore((s) => s.closeModal);

  // Reflection fields typed during a session are kept with it
  // (activeSessionStore), so closing the modal, reloading or a failed save
  // doesn't lose them: resuming a session restores its draft.
  const [draft, setDraft] = useState<ReflectionDraft>(() => {
    const restored = isTaskBased ? null : timer.session;
    return restored
      ? { feeling: restored.feeling ?? null, notes: restored.notes ?? "", metric: restored.metricValue ?? "" }
      : EMPTY_DRAFT;
  });
  const [result, setResult] = useState<SaveResult>("idle");
  const [saving, setSaving] = useState(false);
  const [pendingSave, setPendingSave] = useState<SavePayload | null>(null);
  const [savedKind, setSavedKind] = useState<SavedKind>("activity");
  // Guards against a second save while one is in flight (double click).
  const savingRef = useRef(false);

  const blocker = getCompletionBlocker(config, {
    itemCount: items.length,
    elapsedSeconds: timer.elapsedSeconds,
  });

  useEffect(() => {
    if (result !== "saved") return;
    const timeout = setTimeout(closeModal, AUTO_CLOSE_MS);
    return () => clearTimeout(timeout);
  }, [result, closeModal]);

  // The timer setters are no-ops when this cell has no session.
  const setMetric = (metric: string) => {
    setDraft((d) => ({ ...d, metric }));
    timer.setMetricValue(metric);
  };
  const setNotes = (notes: string) => {
    setDraft((d) => ({ ...d, notes }));
    timer.setNotes(notes);
  };
  const setFeeling = (feeling: Feeling) => {
    setDraft((d) => ({ ...d, feeling }));
    timer.setFeeling(feeling);
  };

  const save = async (payload: SavePayload) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (payload.kind === "task") {
        // Items, the status (done rule: done once every item is checked) and the reflection in one write.
        await completeTaskCell(track.id, cell.dayIndex, payload.items, payload.reflection);
      } else if (payload.kind === "items") {
        // The checklist as it is: the status follows its items (in progress).
        await saveTasks(track.id, cell.dayIndex, payload.items);
      } else {
        // Persist session and force the cell done (never toggles it off).
        await completeSessionCell(track.id, cell.dayIndex, payload.session, payload.reflection);
        timer.reset();
      }
      setPendingSave(null);
      setSavedKind(payload.kind !== "items" ? "activity" : payload.items.length > 0 ? "progress" : "cleared");
      if ("vibrate" in navigator) navigator.vibrate(50);
      setResult("saved");
    } catch (err: unknown) {
      // Technical details go to the console; the UI shows a human message and
      // keeps the payload (and the persisted session) for "Reintentar".
      console.error("[ActivityModal] Failed to save the activity", err);
      setPendingSave(payload);
      setResult("error");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  /** Validates and saves the activity with the reflection drafted so far.
   *  `withItems`: the checklist to save when it was just changed (all checked). */
  const completeWith = (withItems: Item[]) => {
    if (blocker) return;
    // Fields left blank keep what the cell already has (e.g. the last BPM).
    const reflection = buildReflection(config, storedReflection ?? cell.reflection, draft);
    if (isTaskBased) {
      void save({ kind: "task", items: withItems, reflection });
      return;
    }
    // The session stops counting at save time: the duration comes from its
    // timestamps (pauses excluded), measured now, so "Reintentar" saves the same.
    const frozen = timer.freeze();
    const session: Session = frozen
      ? { duration: frozen.durationSeconds, startedAt: frozen.startedAt }
      : { duration: 0, startedAt: Date.now() }; // session without a timer
    void save({ kind: "session", session, reflection });
  };
  const complete = () => completeWith(items);

  /** Saves the checklist without completing the day: its status follows the items. */
  const saveProgress = () => void save({ kind: "items", items });

  const retry = () => {
    if (pendingSave) void save(pendingSave);
  };

  /** Back to editing after a save ("Añadir más"): items are kept, the
   *  reflection draft starts over (the saved session was already cleared). */
  const reset = () => {
    setResult("idle");
    setDraft(EMPTY_DRAFT);
  };

  return {
    draft,
    setMetric,
    setNotes,
    setFeeling,
    /** Why it can't be saved yet, or null. */
    blocker,
    saving,
    result,
    savedKind,
    canRetry: pendingSave !== null,
    complete,
    completeWith,
    saveProgress,
    retry,
    reset,
  };
}
