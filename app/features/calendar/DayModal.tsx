"use client";
import { useRef, useState } from "react";
import { Modal } from "@/app/components/Modal";
import { useTrackStore } from "@/app/store/trackStore";
import { SAVE_TASKS_ERROR } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";
import type { Cell } from "@/app/lib/types";
import { AiStartButton } from "@/app/features/ai-start/AiStartButton";
import { formatFullDate } from "./dateLabels";
import { addDayTask, removeDayTask, toggleDayTask, trackDays } from "./dayEdits";
import type { TrackDay } from "./dayEdits";
import { PixelCheck } from "@/app/components/pixel/PixelCheck";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

interface DayModalProps {
  dateKey: string; // "YYYY-MM-DD"
  /** The cells the calendar shows, by id (useCalendarCells). They follow the grid store, and
   *  the day is read from them on every render: this window keeps no list of its own. */
  cells: Readonly<Record<string, Cell>>;
  onClose: () => void;
}

export function DayModal({ dateKey, cells, onClose }: DayModalProps) {
  const { tracks } = useTrackStore();
  const title = formatFullDate(dateKey);

  // Each track on this day, as the app has it now. A change made here goes to the newest list
  // of its day and comes back through `cells` (dayEdits.ts), like one made anywhere else
  // meanwhile: a task put back from the trash, what "Empezar con IA" keeps in a task.
  const days = trackDays(tracks, cells, dateKey);
  const daysWithTasks = days.filter((day) => day.tasks.length > 0);
  // In the picker, the tracks with tasks on this day come first, then the rest.
  const pickerTracks = [...daysWithTasks, ...days.filter((day) => day.tasks.length === 0)].map((day) => day.track);

  const [newTaskText, setNewTaskText] = useState("");
  const [selectedTrackId, setSelectedTrackId] = useState(() => daysWithTasks[0]?.track.id ?? tracks[0]?.id ?? "");
  const [saving, setSaving] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  // A change that can't be stored is undone by the store: here it is only told.
  const toggleTask = async (day: TrackDay, taskId: string) => {
    if (togglingIds.has(taskId)) return;
    setTogglingIds((prev) => new Set(prev).add(taskId));
    try {
      await toggleDayTask(day, taskId);
    } catch {
      toast.error(SAVE_TASKS_ERROR);
    } finally {
      setTogglingIds((prev) => { const s = new Set(prev); s.delete(taskId); return s; });
    }
  };

  const addTask = async () => {
    const text = newTaskText.trim();
    const day = days.find((d) => d.track.id === selectedTrackId);
    if (!text || !day || saving) return;
    setNewTaskText("");
    setSaving(true);
    try {
      await addDayTask(day, text);
      inputRef.current?.focus();
    } catch {
      // What was typed goes back to the field.
      setNewTaskText(text);
      toast.error(SAVE_TASKS_ERROR);
    } finally {
      setSaving(false);
    }
  };

  const deleteTask = async (day: TrackDay, taskId: string) => {
    try {
      await removeDayTask(day, taskId);
    } catch {
      toast.error(SAVE_TASKS_ERROR);
    }
  };

  return (
    <Modal open onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">

        {/* Habit status for this day */}
        {days.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {days.map(({ track, cell }) => {
              const isDone = cell.status === "done";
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
        {daysWithTasks.length > 0 ? (
          <div className="flex flex-col gap-3 max-h-60 overflow-y-auto -m-1 p-1">
            {daysWithTasks.map((day) => {
              const { track, cell, tasks } = day;
              return (
                <div key={track.id}>
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <TrackIcon track={track} />
                    <span className="text-xs font-bold" style={{ color: track.color }}>
                      {track.name}
                    </span>
                  </div>
                  <ul className="flex flex-col gap-1">
                    {tasks.map((task) => (
                      <li key={task.id} className="flex items-center gap-1">
                        <button
                          onClick={() => toggleTask(day, task.id)}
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
                          dayItems={tasks}
                          cell={cell}
                          className="shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center"
                        />
                        {/* Always visible: a touch screen has no hover to reveal it with. */}
                        <button
                          onClick={() => deleteTask(day, task.id)}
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
              );
            })}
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
              {pickerTracks.map((t) => (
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
