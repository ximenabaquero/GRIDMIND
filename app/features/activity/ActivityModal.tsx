"use client";
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { Track, Cell, TrackConfig, Item, Session, Reflection } from "@/app/lib/types";
import { useGridStore } from "@/app/store/gridStore";
import { useUIStore } from "@/app/store/uiStore";
import { useTrackStore } from "@/app/store/trackStore";
import { nanoid } from "@/app/lib/nanoid";
import { checkAllItems, countPendingItems } from "@/app/lib/cellStatus";
import { useSessionTimer } from "./useSessionTimer";
import { CloseSessionConfirm } from "./CloseSessionConfirm";
import { ActiveSessionNotice } from "./ActiveSessionNotice";
import { openActiveSessionModal } from "./openActiveSession";
import { PendingItemsConfirm } from "./PendingItemsConfirm";

interface ActivityModalProps {
  track: Track;
  cell: Cell;
}

/** Track configs persisted before the current TrackConfig shape: legacy `kind`
 *  values ("practice" | "habit" | "effort") and flat fields instead of the nested
 *  taskMode / sessionMode / reflectionFields. Every field is optional. */
interface LegacyTrackConfig extends Partial<Omit<TrackConfig, "kind">> {
  kind?: TrackConfig["kind"] | "practice" | "habit" | "effort";
  mustHaveItems?: boolean;
  hasTimer?: boolean;
  minDuration?: number;
  hasRating?: boolean;
  hasMetric?: boolean;
  hasNotes?: boolean;
  metricLabel?: string;
}

type Phase = "prepare" | "capture" | "reflect" | "saved" | "error";
type Feeling = "rough" | "solid" | "flow";

/** Exactly what a save sends, kept so "Retry" re-sends the same data. */
type SavePayload =
  | { kind: "task"; items: Item[]; reflection?: Reflection }
  | { kind: "items"; items: Item[] } // checklist saved without completing (done rule)
  | { kind: "session"; session: Session; reflection?: Reflection };

const FEELINGS: { key: Feeling; label: string; rating: 1 | 3 | 5 }[] = [
  { key: "rough", label: "Rough", rating: 1 },
  { key: "solid", label: "Solid", rating: 3 },
  { key: "flow", label: "Flow", rating: 5 },
];

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function formatDuration(s: number): string {
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m`;
}

export function ActivityModal({ track, cell }: ActivityModalProps) {
  // Normalize legacy/flat config shapes into the current TrackConfig once per track.config.
  const config = useMemo<TrackConfig>(() => {
    const rawConfig: LegacyTrackConfig = track.config;
    return {
      ...rawConfig,
      kind:
        rawConfig.kind === "practice"
          ? "session-based"
          : rawConfig.kind === "habit" || rawConfig.kind === "effort"
          ? "task-based"
          : rawConfig.kind,
      reflectionLevel: rawConfig.reflectionLevel ?? "optional",
      taskMode:
        rawConfig.kind === "habit" || rawConfig.kind === "effort"
          ? { mustHaveItems: rawConfig.mustHaveItems ?? false }
          : rawConfig.taskMode,
      sessionMode:
        rawConfig.kind === "practice"
          ? {
              hasTimer: rawConfig.hasTimer ?? true,
              minDuration: rawConfig.minDuration,
            }
          : rawConfig.sessionMode,
      reflectionFields:
        rawConfig.reflectionFields ?? {
          hasRating: rawConfig.hasRating ?? false,
          hasMetric: rawConfig.hasMetric ?? false,
          hasNotes: rawConfig.hasNotes ?? false,
          metricLabel: rawConfig.metricLabel,
        },
    } as TrackConfig;
  }, [track.config]);
  const isTaskBased = config.kind === "task-based";
  const hasReflection = config.reflectionLevel !== "none";

  const { completeSessionCell, completeTaskCell, saveTasks } = useGridStore();
  const { closeModal, requestCloseModal, closeConfirm, cancelCloseConfirm } = useUIStore();

  // Session timer: persisted (activeSessionStore), elapsed time derived from timestamps.
  const timer = useSessionTimer(cell);
  const sessionElapsed = timer.elapsedSeconds;
  // On mount, a session left open (modal closed, page reloaded) resumes where it was.
  const hasActiveSession = !isTaskBased && timer.isActive;
  // One session at a time: another cell's session blocks starting a timed one here.
  const blockingSession = !isTaskBased && config.sessionMode?.hasTimer ? timer.otherSession : null;
  const blockingTrack = useTrackStore((s) =>
    blockingSession ? s.tracks.find((t) => t.id === blockingSession.trackId) : undefined
  );

  // ─── State ────────────────────────────────────────────────────────────────

  const [phase, setPhase] = useState<Phase>(() => (hasActiveSession ? "capture" : "prepare"));
  const [errorMsg, setErrorMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingSave, setPendingSave] = useState<SavePayload | null>(null);
  const [openingSession, setOpeningSession] = useState(false);
  // Completing a task cell with unchecked items asks first (done rule): what
  // to do once they're checked, "reflect" or "save".
  const [pendingConfirm, setPendingConfirm] = useState<"reflect" | "save" | null>(null);

  // Task-based state
  const [items, setItems] = useState<Item[]>(cell.items ?? []);
  const [newItemText, setNewItemText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  // Reflection state (restored from the session's draft when resuming one)
  const restoredDraft = hasActiveSession ? timer.session : null;
  const [feeling, setFeeling] = useState<Feeling | null>(restoredDraft?.feeling ?? null);
  const [reflectionNotes, setReflectionNotes] = useState(restoredDraft?.notes ?? "");
  const [metricValue, setMetricValue] = useState(restoredDraft?.metricValue ?? "");

  // Refs
  const dismissRef = useRef<NodeJS.Timeout | null>(null);
  const itemInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const keepSessionRef = useRef<HTMLButtonElement>(null);
  const focusBeforeConfirmRef = useRef<HTMLElement | null>(null);
  const wasConfirmingRef = useRef(false);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const taskDoneRef = useRef<HTMLButtonElement>(null);
  const focusStartRef = useRef(false);

  // ─── Validation ───────────────────────────────────────────────────────────

  const canComplete = useCallback((): boolean => {
    if (isTaskBased) {
      // Check if mustHaveItems constraint is met
      if (config.taskMode?.mustHaveItems && items.length === 0) {
        return false;
      }
      return true;
    } else {
      // Session-based: check minDuration if set
      if (config.sessionMode?.minDuration && sessionElapsed < config.sessionMode.minDuration) {
        return false;
      }
      return true;
    }
  }, [isTaskBased, items, sessionElapsed, config]);

  const getErrorMessage = (): string => {
    if (isTaskBased && config.taskMode?.mustHaveItems && items.length === 0) {
      return "Add at least one item to continue";
    }
    if (!isTaskBased && config.sessionMode?.minDuration) {
      const minMins = Math.floor(config.sessionMode.minDuration / 60);
      const elapsed = Math.floor(sessionElapsed / 60);
      return `Need ${minMins}m, have ${elapsed}m`;
    }
    return "";
  };

  // ─── Close confirmation focus ─────────────────────────────────────────────
  // While asking whether to keep the session, focus moves to the confirmation
  // (the rest of the content is inert); backing out of it returns focus to
  // where it was. Layout effect: runs before the browser drops focus from
  // the now-inert content.

  useLayoutEffect(() => {
    if (closeConfirm && !wasConfirmingRef.current) {
      const active = document.activeElement;
      focusBeforeConfirmRef.current =
        active instanceof HTMLElement && active !== document.body ? active : null;
      keepSessionRef.current?.focus();
    } else if (!closeConfirm && wasConfirmingRef.current) {
      const previous = focusBeforeConfirmRef.current;
      if (previous?.isConnected) previous.focus();
      else contentRef.current?.querySelector<HTMLElement>("button:not([disabled]), input, textarea")?.focus();
      focusBeforeConfirmRef.current = null;
    }
    wasConfirmingRef.current = closeConfirm;
  }, [closeConfirm]);

  // Once the other cell's session is discarded, Start takes the place of the
  // notice: move focus there instead of losing it.
  useEffect(() => {
    if (!blockingSession && focusStartRef.current) {
      focusStartRef.current = false;
      startButtonRef.current?.focus();
    }
  }, [blockingSession]);

  // ─── Auto-dismiss after save ──────────────────────────────────────────────

  useEffect(() => {
    if (phase === "saved") {
      dismissRef.current = setTimeout(() => closeModal(), 3000);
    }
    return () => {
      if (dismissRef.current) clearTimeout(dismissRef.current);
    };
  }, [phase, closeModal]);

  // ─── Task item handlers ───────────────────────────────────────────────────

  const addItem = async () => {
    const text = newItemText.trim();
    if (!text) return;
    const updated = [...items, { id: nanoid(), text, done: false }];
    setItems(updated);
    setNewItemText("");
    itemInputRef.current?.focus();
  };

  const toggleItem = async (id: string) => {
    const updated = items.map((item) =>
      item.id === id
        ? { ...item, done: !item.done, completedAt: !item.done ? Date.now() : undefined }
        : item
    );
    setItems(updated);
  };

  const removeItem = async (id: string) => {
    const updated = items.filter((item) => item.id !== id);
    setItems(updated);
  };

  const startEdit = (item: Item) => {
    setEditingId(item.id);
    setEditText(item.text);
    setTimeout(() => editInputRef.current?.focus(), 0);
  };

  const saveEdit = () => {
    const text = editText.trim();
    if (!text) return;
    const updated = items.map((item) =>
      item.id === editingId ? { ...item, text } : item
    );
    setItems(updated);
    setEditingId(null);
    setEditText("");
  };

  // ─── Session handlers ─────────────────────────────────────────────────────

  const startSession = () => {
    // A session of another cell (e.g. started in another tab) blocks it: the
    // notice shows instead of Start.
    if (config.sessionMode?.hasTimer && !timer.start()) return;
    setPhase("capture");
  };

  // Reflection fields typed during a session are kept with it
  // (activeSessionStore), so closing the modal or a failed save doesn't lose
  // them. No-ops when this cell has no session.
  const changeMetric = (value: string) => {
    setMetricValue(value);
    timer.setMetricValue(value);
  };
  const changeNotes = (value: string) => {
    setReflectionNotes(value);
    timer.setNotes(value);
  };
  const changeFeeling = (value: Feeling) => {
    setFeeling(value);
    timer.setFeeling(value);
  };

  // ─── Another cell's session ───────────────────────────────────────────────

  const goToBlockingSession = async () => {
    setOpeningSession(true);
    // On success this modal is replaced by that cell's (keyed by cell).
    if (!(await openActiveSessionModal())) setOpeningSession(false);
  };
  const discardBlockingSession = () => {
    focusStartRef.current = true;
    timer.discardOther();
  };

  // ─── Close confirmation ───────────────────────────────────────────────────

  const keepSessionAndClose = () => closeModal();
  const discardSessionAndClose = () => {
    timer.reset();
    closeModal();
  };

  // ─── Build reflection data ───────────────────────────────────────────────

  const buildReflection = (): Reflection | undefined => {
    if (!hasReflection) return undefined;

    // The saved reflection replaces the stored one, so a field left blank this
    // time (BPM, notes, feeling) keeps the value of the previous session instead
    // of being wiped. Only defined values are set: an `undefined` key would
    // still count as "has a reflection".
    const previous = cell.reflection;
    const reflection: Reflection = {};

    if (config.reflectionFields.hasRating) {
      if (feeling) {
        reflection.rating = FEELINGS.find((f) => f.key === feeling)!.rating;
        reflection.feeling = feeling;
      } else {
        reflection.rating = previous?.rating ?? 3;
        if (previous?.feeling) reflection.feeling = previous.feeling;
      }
    }

    if (config.reflectionFields.hasNotes) {
      const notes = reflectionNotes.trim() || previous?.notes;
      if (notes) reflection.notes = notes;
    }

    if (config.reflectionFields.hasMetric) {
      const parsed = metricValue.trim() === "" ? NaN : Number(metricValue);
      const metric = Number.isFinite(parsed) ? parsed : previous?.metric;
      if (metric !== undefined) reflection.metric = metric;
    }

    return Object.keys(reflection).length > 0 ? reflection : undefined;
  };

  // ─── Complete activity ───────────────────────────────────────────────────

  const saveActivity = async (payload: SavePayload) => {
    if (saving) return;
    setSaving(true);
    setErrorMsg("");
    try {
      if (payload.kind === "task") {
        // Persist items, the status (done: every item is checked) and the reflection in one write.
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
      if ("vibrate" in navigator) navigator.vibrate(50);
      setPhase("saved");
    } catch (err: unknown) {
      // Technical details go to the console; the UI shows a human message and
      // keeps the payload (and the persisted session) for "Retry".
      console.error("[ActivityModal] Failed to save the activity", err);
      setPendingSave(payload);
      setPhase("error");
    } finally {
      setSaving(false);
    }
  };

  const completeActivity = () => {
    setErrorMsg("");

    if (!canComplete()) {
      setErrorMsg(getErrorMessage());
      return;
    }

    if (isTaskBased) {
      if (countPendingItems(items) > 0) {
        // Done rule: ask first (the question shows in the capture phase).
        setPhase("capture");
        setPendingConfirm("save");
        return;
      }
      void saveActivity({ kind: "task", items, reflection: buildReflection() });
      return;
    }

    // The session stops counting at save time: the duration comes from its
    // timestamps (pauses excluded), measured now, so "Retry" saves the same.
    const frozen = timer.freeze();
    const session: Session = frozen
      ? { duration: frozen.durationSeconds, startedAt: frozen.startedAt }
      : { duration: 0, startedAt: Date.now() }; // session without a timer
    void saveActivity({ kind: "session", session, reflection: buildReflection() });
  };

  const retrySave = () => {
    if (pendingSave) void saveActivity(pendingSave);
  };

  // ─── Pending items (done rule, app/lib/cellStatus.ts) ────────────────────
  // A task cell with items is done only when every item is checked.

  const requestTaskCompletion = (next: "reflect" | "save") => {
    if (countPendingItems(items) > 0) setPendingConfirm(next);
    else if (next === "reflect") setPhase("reflect");
    else completeActivity();
  };
  const checkPendingAndComplete = () => {
    const checked = checkAllItems(items, Date.now());
    setItems(checked);
    setPendingConfirm(null);
    if (pendingConfirm === "reflect") setPhase("reflect");
    else void saveActivity({ kind: "task", items: checked, reflection: buildReflection() });
  };
  const saveWithoutCompleting = () => {
    setPendingConfirm(null);
    void saveActivity({ kind: "items", items });
  };
  const backFromPending = () => {
    setPendingConfirm(null);
    setTimeout(() => taskDoneRef.current?.focus(), 0);
  };

  // ─── Render ──────────────────────────────────────────────────────────────

  const doneItems = items.filter((item) => item.done).length;
  const itemProgress = items.length > 0 ? `${doneItems}/${items.length}` : "0 items";
  // The track icon is already in the modal title. Session time is shown only when the big
  // timer isn't on screen and the session has actually started (e.g. while reflecting).
  const timerVisible = phase === "capture" && !!config.sessionMode?.hasTimer;
  const headerStatus = isTaskBased
    ? itemProgress
    : sessionElapsed > 0 && !timerVisible
      ? formatDuration(sessionElapsed)
      : null;

  return (
    <div className="flex flex-col gap-4 w-full max-w-md">
      {/* Phase content. Inert (and dimmed) while the close confirmation is
          shown, so the running timer stays visible but can't be focused. */}
      <div
        ref={contentRef}
        inert={closeConfirm || pendingConfirm !== null}
        className={`flex flex-col gap-4 transition-opacity ${closeConfirm || pendingConfirm ? "opacity-40" : ""}`}
      >
      {/* ─── HEADER ─────────────────────────────────────────────────────── */}
      {(headerStatus || phase === "saved") && (
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="text-xs text-text-muted">{headerStatus}</span>
          {phase === "saved" && <span className="text-xs text-emerald-400">✓ Saved</span>}
        </div>
      )}

      {/* ─── PREPARE PHASE ──────────────────────────────────────────────── */}
      <AnimatePresence mode="wait">
        {phase === "prepare" && (
          <motion.div
            key="prepare"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex flex-col gap-3"
          >
            {isTaskBased ? (
              <>
                <div className="text-sm text-text-muted">
                  {config.taskMode?.mustHaveItems
                    ? "Create at least one task and press Start when ready"
                    : "Create tasks with +, then press Start to complete"}
                </div>
                <div className="flex gap-2">
                  <input
                    ref={itemInputRef}
                    type="text"
                    value={newItemText}
                    onChange={(e) => setNewItemText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") addItem();
                    }}
                    placeholder="Add a task..."
                    className="flex-1 bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder-text-muted outline-none focus:border-violet-500 transition-colors"
                  />
                  <button
                    onClick={addItem}
                    aria-label="Add task"
                    className="px-3 py-2 rounded-md text-sm font-medium bg-violet-500/20 text-violet-300 hover:bg-violet-500/30 transition-colors"
                  >
                    +
                  </button>
                </div>
                {items.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    {items.map((item) => (
                      <li key={item.id} className="flex items-center gap-2">
                        <button
                          onClick={() => toggleItem(item.id)}
                          aria-label={item.done ? "Mark item not done" : "Mark item done"}
                          className="shrink-0 w-4 h-4 rounded border flex items-center justify-center transition-colors"
                          style={{
                            backgroundColor: item.done ? track.color : "transparent",
                            borderColor: item.done ? track.color : "rgba(255,255,255,0.2)",
                          }}
                        >
                          {item.done && (
                            <svg viewBox="0 0 10 10" fill="none" className="w-2.5 h-2.5">
                              <path
                                d="M2 5.5L4 7.5L8 3"
                                stroke="white"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                        </button>
                        <span
                          className={`flex-1 text-sm transition-colors ${
                            item.done ? "line-through text-text-muted" : "text-text-primary"
                          }`}
                        >
                          {item.text}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : blockingSession ? null : (
              <div className="text-sm text-text-muted">
                {config.sessionMode?.minDuration
                  ? `Session must be at least ${Math.floor(config.sessionMode.minDuration / 60)}m`
                  : "Ready to start your session"}
              </div>
            )}
          </motion.div>
        )}

        {/* ─── CAPTURE PHASE (TASK-BASED) ─────────────────────────────── */}
        {phase === "capture" && isTaskBased && (
          <motion.div
            key="capture-task"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex flex-col gap-3"
          >
            {/* Item input */}
            <div className="flex gap-2">
              <input
                ref={itemInputRef}
                type="text"
                value={newItemText}
                onChange={(e) => setNewItemText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addItem();
                }}
                placeholder="Add an item..."
                className="flex-1 bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder-text-muted outline-none focus:border-violet-500 transition-colors"
              />
              <button
                onClick={addItem}
                aria-label="Add item"
                className="px-3 py-2 rounded-md text-sm font-medium bg-violet-500/20 text-violet-300 hover:bg-violet-500/30 transition-colors"
              >
                +
              </button>
            </div>

            {/* Item list */}
            {items.length > 0 && (
              <ul className="flex flex-col gap-2">
                {items.map((item) => (
                  <li key={item.id} className="flex items-center gap-2">
                    {editingId === item.id ? (
                      <>
                        <div className="shrink-0 w-4" />
                        <input
                          ref={editInputRef}
                          type="text"
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") saveEdit();
                            if (e.key === "Escape") {
                              setEditingId(null);
                              setEditText("");
                            }
                          }}
                          className="flex-1 bg-bg-elevated border border-border rounded-md px-2 py-1 text-sm text-text-primary outline-none focus:border-violet-500 transition-colors"
                        />
                        <button
                          onClick={saveEdit}
                          aria-label="Save edit"
                          className="text-xs px-2 py-1 rounded transition-colors text-emerald-400 hover:bg-emerald-400/10"
                        >
                          ✓
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => toggleItem(item.id)}
                          aria-label={item.done ? "Mark item not done" : "Mark item done"}
                          className="shrink-0 w-4 h-4 rounded border flex items-center justify-center transition-colors"
                          style={{
                            backgroundColor: item.done ? track.color : "transparent",
                            borderColor: item.done ? track.color : "rgba(255,255,255,0.2)",
                          }}
                        >
                          {item.done && (
                            <svg viewBox="0 0 10 10" fill="none" className="w-2.5 h-2.5">
                              <path
                                d="M2 5.5L4 7.5L8 3"
                                stroke="white"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                        </button>
                        <span
                          className={`flex-1 text-sm transition-colors ${
                            item.done ? "line-through text-text-muted" : "text-text-primary"
                          }`}
                        >
                          {item.text}
                        </span>
                        <button
                          onClick={() => startEdit(item)}
                          aria-label="Edit item"
                          className="text-xs px-2 py-1 rounded transition-colors text-text-muted hover:text-text-secondary"
                        >
                          ✎
                        </button>
                        <button
                          onClick={() => removeItem(item.id)}
                          aria-label="Delete item"
                          className="text-xs px-2 py-1 rounded transition-colors text-text-muted hover:text-red-400"
                        >
                          ✕
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}

        {/* ─── CAPTURE PHASE (SESSION-BASED) ──────────────────────────── */}
        {phase === "capture" && !isTaskBased && (
          <motion.div
            key="capture-session"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex flex-col gap-4"
          >
            {/* Timer */}
            {config.sessionMode?.hasTimer && (
              <div className="flex flex-col items-center gap-3">
                <div role="timer" className="text-5xl font-bold text-violet-400 font-mono">
                  {formatTime(sessionElapsed)}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={timer.toggle}
                    className={`px-4 py-2 rounded-md font-medium text-sm transition-colors ${
                      timer.isRunning
                        ? "bg-white/10 text-text-primary hover:bg-white/15"
                        : "bg-green-500 text-white hover:bg-green-600"
                    }`}
                  >
                    {timer.isRunning ? "⏸ Pause" : "▶ Resume"}
                  </button>
                </div>
              </div>
            )}

            {/* Metric input (during session) */}
            {config.reflectionFields.hasMetric && (
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-text-muted">
                  {config.reflectionFields.metricLabel || "Metric"}
                </label>
                <input
                  type="number"
                  value={metricValue}
                  onChange={(e) => changeMetric(e.target.value)}
                  placeholder="Enter value"
                  className="bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder-text-muted outline-none focus:border-violet-500 transition-colors"
                />
              </div>
            )}
          </motion.div>
        )}

        {/* ─── REFLECT PHASE ──────────────────────────────────────────── */}
        {phase === "reflect" && hasReflection && (
          <motion.div
            key="reflect"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex flex-col gap-3"
          >
            {/* Rating */}
            {config.reflectionFields.hasRating && (
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-text-muted">How did it feel?</label>
                <div className="flex gap-2">
                  {FEELINGS.map((f) => (
                    <button
                      key={f.key}
                      onClick={() => changeFeeling(f.key)}
                      className={`flex-1 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                        feeling === f.key
                          ? "bg-violet-500 text-white"
                          : "bg-white/5 text-text-muted hover:bg-white/10"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Metric input (in reflection) */}
            {config.reflectionFields.hasMetric && !config.sessionMode && (
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-text-muted">
                  {config.reflectionFields.metricLabel || "Metric"}
                </label>
                <input
                  type="number"
                  value={metricValue}
                  onChange={(e) => changeMetric(e.target.value)}
                  placeholder="Enter value"
                  className="bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder-text-muted outline-none focus:border-violet-500 transition-colors"
                />
              </div>
            )}

            {/* Notes */}
            {config.reflectionFields.hasNotes && (
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-text-muted">Notes (optional)</label>
                <textarea
                  value={reflectionNotes}
                  onChange={(e) => changeNotes(e.target.value)}
                  placeholder="Any thoughts or details?"
                  className="bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder-text-muted outline-none focus:border-violet-500 transition-colors resize-none h-20"
                />
              </div>
            )}
          </motion.div>
        )}

        {/* ─── SAVE ERROR ───────────────────────────────────────────────── */}
        {phase === "error" && (
          <motion.div
            key="save-error"
            role="alert"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="flex flex-col gap-1 text-sm bg-red-400/10 border border-red-400/20 rounded-md px-3 py-2.5"
          >
            <p className="font-medium text-red-400">No se pudo guardar la actividad</p>
            <p className="text-xs text-text-secondary">
              Revisa tu conexión e inténtalo de nuevo. No se perdió nada de lo que escribiste.
            </p>
          </motion.div>
        )}

        {/* ─── VALIDATION ERROR ─────────────────────────────────────────── */}
        {errorMsg && (
          <motion.div
            key="error"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="text-sm text-red-400 bg-red-400/10 border border-red-400/20 rounded-md px-3 py-2 text-center"
          >
            {errorMsg}
          </motion.div>
        )}

        {/* ─── SAVED STATE ──────────────────────────────────────────────── */}
        {phase === "saved" && (
          <motion.div
            key="saved"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="text-sm text-emerald-400 bg-emerald-400/10 border border-emerald-400/20 rounded-md px-3 py-2 text-center"
          >
            ✓ Activity saved!
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      {/* ─── ACTION BUTTONS ────── */}

      {/* CLOSE CONFIRMATION (replaces the actions; see uiStore.requestCloseModal) */}
      {closeConfirm && (
        <CloseSessionConfirm
          elapsedLabel={formatTime(sessionElapsed)}
          isRunning={timer.isRunning}
          keepRef={keepSessionRef}
          onKeep={keepSessionAndClose}
          onDiscard={discardSessionAndClose}
          onBack={cancelCloseConfirm}
        />
      )}

      {!closeConfirm && (
      <>

      {/* PREPARE PHASE — ANOTHER CELL'S SESSION IN PROGRESS (replaces Start) */}
      {phase === "prepare" && blockingSession && (
        <ActiveSessionNotice
          session={blockingSession}
          track={blockingTrack}
          elapsedLabel={formatTime(timer.otherElapsedSeconds)}
          opening={openingSession}
          onGoToSession={goToBlockingSession}
          onDiscard={discardBlockingSession}
        />
      )}

      {/* PREPARE PHASE */}
      {phase === "prepare" && !blockingSession && (
        <div className="flex gap-2">
          <button
            ref={startButtonRef}
            onClick={isTaskBased ? () => setPhase("capture") : startSession}
            className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-violet-500 text-white hover:bg-violet-600 transition-colors"
          >
            {isTaskBased ? "Start" : config.sessionMode?.hasTimer ? "Start Timer" : "Begin"}
          </button>
          <button
            onClick={closeModal}
            className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors"
          >
            Skip
          </button>
        </div>
      )}

      {/* CAPTURE PHASE - TASK BASED: PENDING ITEMS (replaces the actions) */}
      {phase === "capture" && isTaskBased && pendingConfirm && (
        <PendingItemsConfirm
          count={countPendingItems(items)}
          onCheckAll={checkPendingAndComplete}
          onSaveProgress={saveWithoutCompleting}
          onBack={backFromPending}
        />
      )}

      {/* CAPTURE PHASE - TASK BASED */}
      {phase === "capture" && isTaskBased && !pendingConfirm && (
        <div className="flex gap-2">
          <button
            ref={taskDoneRef}
            onClick={() => requestTaskCompletion(hasReflection ? "reflect" : "save")}
            className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-violet-500 text-white hover:bg-violet-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={!canComplete()}
          >
            Done
          </button>
          {hasReflection && config.reflectionLevel === "optional" && (
            <button
              onClick={() => requestTaskCompletion("save")}
              disabled={!canComplete()}
              className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Skip
            </button>
          )}
          {items.length > 0 && (
            <button
              onClick={() => setPhase("prepare")}
              className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors"
            >
              Back
            </button>
          )}
        </div>
      )}

      {/* CAPTURE PHASE - SESSION BASED */}
      {phase === "capture" && !isTaskBased && (
        <>
          {config.sessionMode?.minDuration && sessionElapsed < config.sessionMode.minDuration && (
            <div className="text-xs text-red-400 bg-red-400/10 border border-red-400/20 rounded-md px-3 py-2 text-center">
              Need {Math.floor(config.sessionMode.minDuration / 60)}m minimum
            </div>
          )}
          <div className="flex gap-2">
            <button
              onClick={() =>
                hasReflection ? setPhase("reflect") : completeActivity()
              }
              className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-violet-500 text-white hover:bg-violet-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={
                config.sessionMode?.minDuration
                  ? sessionElapsed < config.sessionMode.minDuration
                  : false
              }
            >
              Done
            </button>
            {config.reflectionLevel === "optional" && (
              <button
                onClick={completeActivity}
                className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors"
              >
                Skip
              </button>
            )}
          </div>
        </>
      )}

      {/* REFLECT PHASE */}
      {phase === "reflect" && (
        <div className="flex gap-2">
          <button
            onClick={completeActivity}
            disabled={saving}
            className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-violet-500 text-white hover:bg-violet-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? "Guardando…" : "Save"}
          </button>
          <button
            onClick={() => setPhase("capture")}
            className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors"
          >
            Back
          </button>
        </div>
      )}

      {/* ERROR PHASE */}
      {phase === "error" && (
        <div className="flex gap-2">
          <button
            onClick={retrySave}
            disabled={saving || !pendingSave}
            className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-violet-500 text-white hover:bg-violet-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? "Guardando…" : "Reintentar"}
          </button>
          <button
            onClick={requestCloseModal}
            className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* SAVED PHASE */}
      {phase === "saved" && (
        <div className="flex gap-2">
          <button
            onClick={closeModal}
            className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 transition-colors"
          >
            Done
          </button>
          <button
            onClick={() => {
              // Keep already-saved items; only reset reflection scratch state
              // (the saved session was already cleared from activeSessionStore).
              setPhase("prepare");
              setFeeling(null);
              setReflectionNotes("");
              setMetricValue("");
            }}
            className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors"
          >
            Add more
          </button>
        </div>
      )}
      </>
      )}
    </div>
  );
}
