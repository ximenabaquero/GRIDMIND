"use client";
import { useState, useRef, useMemo, useEffect } from "react";
import { flushSync } from "react-dom";
import { Modal } from "@/app/components/Modal";
import { useTrackStore } from "@/app/store/trackStore";
import { SAVE_TASKS_ERROR, useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";
import { nanoid } from "@/app/lib/nanoid";
import { getWeekIdUTC, getDayIndexUTC } from "@/app/lib/types";
import type { CellStatus, Task } from "@/app/lib/types";
import { keepsFiles } from "@/app/features/task-files/fileActions";
import { onTaskRestored, taskDeleted } from "@/app/features/task-trash/trashStore";
import { restoreInto } from "@/app/lib/taskTrash";
import { AiStartButton } from "@/app/features/ai-start/AiStartButton";
import { withAiNotes } from "@/app/lib/aiAssist";
import { formatFullDate, parseDateKey } from "./dateLabels";
import type { DayTask, DayStatus } from "./useCalendarCells";
import { PixelCheck } from "@/app/components/pixel/PixelCheck";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

interface DayModalProps {
  dateKey: string; // "YYYY-MM-DD"
  dayTasks: DayTask[];
  dayStatuses: DayStatus[];
  onClose: () => void;
}

export function DayModal({ dateKey, dayTasks, dayStatuses, onClose }: DayModalProps) {
  const { tracks } = useTrackStore();
  const { saveTasksForWeek } = useGridStore();

  const [y, m0, d] = parseDateKey(dateKey);
  const weekId = getWeekIdUTC(y, m0, d);
  const dayIndex = getDayIndexUTC(y, m0, d);
  const title = formatFullDate(dateKey);

  // Local task state, initialized once from props (component remounts per dateKey)
  const [tasksByTrack, setTasksByTrack] = useState<Record<string, Task[]>>(() => {
    const grouped: Record<string, Task[]> = {};
    for (const dt of dayTasks) {
      if (!grouped[dt.track.id]) grouped[dt.track.id] = [];
      grouped[dt.track.id].push(dt.task);
    }
    return grouped;
  });

  // Status of each track's cell on this day, as loaded: a save needs the
  // previous status when the grid store doesn't hold that cell (another week).
  // A day done without tasks is only in dayStatuses.
  const [statusByTrack] = useState<Record<string, CellStatus>>(() =>
    Object.fromEntries([
      ...dayStatuses.map((s) => [s.track.id, s.status]),
      ...dayTasks.map((dt) => [dt.track.id, dt.cell.status]),
    ])
  );

  const [newTaskText, setNewTaskText] = useState("");
  const [selectedTrackId, setSelectedTrackId] = useState(() => {
    const firstWithTasks = tracks.find((t) => dayTasks.some((dt) => dt.track.id === t.id));
    return firstWithTasks?.id ?? tracks[0]?.id ?? "";
  });
  const [saving, setSaving] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  // A task deleted here and put back ("Deshacer") returns to this copy of the day too:
  // the next save sends the whole list, and would take it out again. It comes as soon as
  // it is on its way, before it is stored: a change made here meanwhile has to carry it.
  useEffect(
    () =>
      onTaskRestored((task) => {
        if (task.weekId !== weekId || task.dayIndex !== dayIndex) return;
        setTasksByTrack((prev) => {
          const list = prev[task.trackId] ?? [];
          return {
            ...prev,
            // `undone`: it couldn't be stored after all, and it is still in the trash.
            [task.trackId]: task.undone
              ? list.filter((t) => t.id !== task.item.id)
              : restoreInto(list, task.item, task.index),
          };
        });
      }),
    [weekId, dayIndex]
  );

  const tracksWithTasks = tracks.filter((t) => (tasksByTrack[t.id]?.length ?? 0) > 0);

  const toggleTask = async (trackId: string, taskId: string) => {
    if (togglingIds.has(taskId)) return;
    const previous = tasksByTrack[trackId] ?? [];
    const updated = previous.map((t) =>
      t.id === taskId ? { ...t, done: !t.done } : t
    );
    setTasksByTrack((prev) => ({ ...prev, [trackId]: updated }));
    setTogglingIds((prev) => new Set(prev).add(taskId));
    try {
      await saveTasksForWeek(trackId, weekId, dayIndex, updated, statusByTrack[trackId], previous);
    } catch {
      setTasksByTrack((prev) => ({ ...prev, [trackId]: previous }));
      toast.error(SAVE_TASKS_ERROR);
    } finally {
      setTogglingIds((prev) => { const s = new Set(prev); s.delete(taskId); return s; });
    }
  };

  const addTask = async () => {
    const text = newTaskText.trim();
    if (!text || !selectedTrackId || saving) return;
    const newTask: Task = { id: nanoid(), text, done: false };
    const previous = tasksByTrack[selectedTrackId] ?? [];
    const updated = [...previous, newTask];
    setTasksByTrack((prev) => ({ ...prev, [selectedTrackId]: updated }));
    setNewTaskText("");
    setSaving(true);
    try {
      await saveTasksForWeek(selectedTrackId, weekId, dayIndex, updated, statusByTrack[selectedTrackId], previous);
      inputRef.current?.focus();
    } catch {
      // Revert optimistic update and restore input text
      setTasksByTrack((prev) => ({ ...prev, [selectedTrackId]: previous }));
      setNewTaskText(text);
      toast.error(SAVE_TASKS_ERROR);
    } finally {
      setSaving(false);
    }
  };

  const deleteTask = async (trackId: string, taskId: string) => {
    const previous = tasksByTrack[trackId] ?? [];
    const index = previous.findIndex((t) => t.id === taskId);
    const task = previous[index];
    if (keepsFiles(task)) return;
    const updated = previous.filter((t) => t.id !== taskId);
    setTasksByTrack((prev) => ({ ...prev, [trackId]: updated }));
    try {
      // With the list as it was: a task "en bucle" erased here isn't given to this day again.
      await saveTasksForWeek(trackId, weekId, dayIndex, updated, statusByTrack[trackId], previous);
      if (task) taskDeleted({ trackId, weekId, dayIndex }, task, index);
    } catch {
      setTasksByTrack((prev) => ({ ...prev, [trackId]: previous }));
      toast.error(SAVE_TASKS_ERROR);
    }
  };

  // Tracks with tasks on this day come first, then the rest
  const sortedTracks = useMemo(() => {
    const hasTasks = new Set(
      Object.keys(tasksByTrack).filter((id) => (tasksByTrack[id]?.length ?? 0) > 0)
    );
    return [...tracks].sort((a, b) => (hasTasks.has(a.id) ? 0 : 1) - (hasTasks.has(b.id) ? 0 : 1));
  }, [tracks, tasksByTrack]);

  return (
    <Modal open onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">

        {/* Habit status for this day */}
        {tracks.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {tracks.map((track) => {
              const isDone = dayStatuses.some((s) => s.track.id === track.id);
              return (
                <div
                  key={track.id}
                  className="flex items-center gap-1.5 border-2 px-1.5 py-1 text-[11px]"
                  style={{ borderColor: isDone ? track.color : "var(--border)" }}
                  title={isDone ? `${track.name}: hecho` : `${track.name}: sin hacer`}
                >
                  <TrackIcon track={track} size={16} />
                  <span className={isDone ? "text-text-primary" : "text-text-muted"}>
                    {track.name}
                  </span>
                  {isDone && <PixelIcon name="check" scale={1} style={{ color: track.color }} />}
                </div>
              );
            })}
          </div>
        )}

        {/* Tasks grouped by track */}
        {tracksWithTasks.length > 0 ? (
          <div className="flex flex-col gap-3 max-h-60 overflow-y-auto -m-1 p-1">
            {tracksWithTasks.map((track) => (
              <div key={track.id}>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <TrackIcon track={track} />
                  <span className="text-xs font-bold" style={{ color: track.color }}>
                    {track.name}
                  </span>
                </div>
                <ul className="flex flex-col gap-1">
                  {(tasksByTrack[track.id] ?? []).map((task) => (
                    <li key={task.id} className="flex items-center gap-1">
                      <button
                        onClick={() => toggleTask(track.id, task.id)}
                        aria-label={task.done ? `Desmarcar: ${task.text}` : `Marcar como hecha: ${task.text}`}
                        title={task.done ? "Desmarcar" : "Marcar como hecha"}
                        className="shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center hover:bg-dim"
                      >
                        <PixelCheck checked={task.done} color={track.color} />
                      </button>
                      <span
                        className={`min-w-0 flex-1 break-words text-sm ${
                          task.done ? "pixel-strike text-text-muted" : "text-text-primary"
                        }`}
                      >
                        {task.text}
                      </span>
                      <AiStartButton
                        track={track}
                        item={task}
                        dateKey={dateKey}
                        dayItems={tasksByTrack[track.id] ?? []}
                        cell={{
                          id: `${track.id}_${weekId}_${dayIndex}`,
                          trackId: track.id,
                          weekId,
                          dayIndex,
                          status: statusByTrack[track.id] ?? "empty",
                          items: tasksByTrack[track.id] ?? [],
                        }}
                        // This window sends its own copy of the day with every change: it has
                        // to carry what the task keeps from the moment its save is on its way,
                        // or a change made here before it is stored would send the list
                        // without it. At once (flushSync): the next click reads this list.
                        onKeep={(itemId, notes) =>
                          flushSync(() =>
                            setTasksByTrack((prev) => ({ ...prev, [track.id]: withAiNotes(prev[track.id] ?? [], itemId, notes) }))
                          )
                        }
                        className="shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center"
                      />
                      {/* Always visible: a touch screen has no hover to reveal it with. */}
                      <button
                        onClick={() => deleteTask(track.id, task.id)}
                        className="shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center text-text-muted hover:text-danger hover:bg-dim"
                        aria-label={`Borrar «${task.text}»`}
                        title="Borrar"
                      >
                        <PixelIcon name="trash" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-text-secondary py-2">
            <span aria-hidden="true" className="text-accent">* </span>
            Aún no hay tareas. Agrega una aquí abajo.
          </p>
        )}

        <div className="border-t-2 border-border" />

        {/* Add task */}
        <div className="flex flex-col gap-2">
          <p className="text-xs font-bold text-text-secondary uppercase tracking-wide">
            Agregar tarea
          </p>
          {/* Track picker on its own row, then input + button: in one row, neither
              the track's name nor the placeholder fits. */}
          <div className="flex flex-col gap-2 min-w-0">
            <select
              value={selectedTrackId}
              onChange={(e) => setSelectedTrackId(e.target.value)}
              aria-label="Track de la tarea"
              className="pixel-input pixel-select w-full min-w-0 pl-2 py-2 text-sm"
            >
              {sortedTracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {/* Stacked: next to the button, the monospace placeholder would be cut. */}
            <div className="flex flex-col gap-3 min-w-0">
              <input
                ref={inputRef}
                type="text"
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addTask()}
                placeholder="Descripción de la tarea…"
                aria-label="Descripción de la tarea"
                className="pixel-input min-w-0 px-3 py-2 text-sm"
              />
              <button
                onClick={addTask}
                disabled={!newTaskText.trim() || saving}
                className="pixel-btn pixel-btn-primary pixel-brackets mr-1 mb-1 shrink-0"
              >
                Agregar
              </button>
            </div>
          </div>
        </div>

      </div>
    </Modal>
  );
}
