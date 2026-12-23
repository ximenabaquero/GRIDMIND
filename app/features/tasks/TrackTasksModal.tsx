"use client";
import { useState, KeyboardEvent } from "react";
import type { Track, Task } from "@/app/lib/types";
import { DAY_ABBR, DAY_NAMES } from "@/app/features/calendar/dateLabels";
import { SAVE_TASKS_ERROR, useGridStore } from "@/app/store/gridStore";
import { useUIStore } from "@/app/store/uiStore";
import { toast } from "@/app/store/toastStore";
import { nanoid } from "@/app/lib/nanoid";
import { PixelCheck } from "@/app/components/pixel/PixelCheck";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

/** The ✓ and ✕ of each task: a comfortable size to tap on touch screens. */
const iconButtonClass =
  "shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center";

interface TrackTasksModalProps {
  track: Track;
  weekId: string;
}

export function TrackTasksModal({ track, weekId }: TrackTasksModalProps) {
  const { cells, saveTasks } = useGridStore();
  const { closeModal, openEditTrackModal } = useUIStore();

  const [addingDay, setAddingDay] = useState<number | null>(null);
  const [inputText, setInputText] = useState("");
  const [editingTask, setEditingTask] = useState<{ dayIndex: number; taskId: string } | null>(null);
  const [editText, setEditText] = useState("");

  const getTasksForDay = (dayIndex: number): Task[] => {
    const id = `${track.id}_${weekId}_${dayIndex}`;
    return cells[id]?.items ?? [];
  };

  const toggleTask = async (dayIndex: number, taskId: string) => {
    try {
      const tasks = getTasksForDay(dayIndex);
      const updated = tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t));
      await saveTasks(track.id, dayIndex, updated);
    } catch {
      toast.error(SAVE_TASKS_ERROR);
    }
  };

  const removeTask = async (dayIndex: number, taskId: string) => {
    try {
      const tasks = getTasksForDay(dayIndex);
      const updated = tasks.filter((t) => t.id !== taskId);
      await saveTasks(track.id, dayIndex, updated);
    } catch {
      toast.error(SAVE_TASKS_ERROR);
    }
  };

  const startEdit = (dayIndex: number, task: Task) => {
    setEditingTask({ dayIndex, taskId: task.id });
    setEditText(task.text);
  };

  const saveEdit = async () => {
    if (!editingTask) return;
    const text = editText.trim();
    if (!text) return;
    try {
      const tasks = getTasksForDay(editingTask.dayIndex);
      const updated = tasks.map((t) => (t.id === editingTask.taskId ? { ...t, text } : t));
      await saveTasks(track.id, editingTask.dayIndex, updated);
      setEditingTask(null);
      setEditText("");
    } catch {
      toast.error(SAVE_TASKS_ERROR);
    }
  };

  const cancelEdit = () => {
    setEditingTask(null);
    setEditText("");
  };

  const addTask = async (dayIndex: number) => {
    const text = inputText.trim();
    if (!text) return;
    try {
      const tasks = getTasksForDay(dayIndex);
      const updated = [...tasks, { id: nanoid(), text, done: false }];
      setInputText("");
      setAddingDay(null);
      await saveTasks(track.id, dayIndex, updated);
    } catch {
      // Back to the field, unless another task is being written.
      setAddingDay((day) => day ?? dayIndex);
      setInputText((current) => current || text);
      toast.error(SAVE_TASKS_ERROR);
    }
  };

  const handleKeyDown = async (e: KeyboardEvent<HTMLInputElement>, dayIndex: number) => {
    // Escape is up to Modal: it leaves the field if it has text, and closes otherwise.
    if (e.key === "Enter") await addTask(dayIndex);
  };

  const handleEditKeyDown = async (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") await saveEdit();
    if (e.key === "Escape") {
      // Cancels the edit only, not the whole modal.
      e.stopPropagation();
      cancelEdit();
    }
  };

  // Summary
  let totalCount = 0;
  let doneCount = 0;
  for (let i = 0; i < 7; i++) {
    const t = getTasksForDay(i);
    totalCount += t.length;
    doneCount += t.filter((t) => t.done).length;
  }

  const pendingCount = totalCount - doneCount;

  const daysWithTasks = Array.from({ length: 7 }, (_, i) => i).filter(
    (i) => getTasksForDay(i).length > 0
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Summary */}
      {totalCount > 0 ? (
        <p className="text-xs text-text-secondary">
          {pendingCount} {pendingCount === 1 ? "pendiente" : "pendientes"} · {doneCount}{" "}
          {doneCount === 1 ? "hecha" : "hechas"} esta semana
        </p>
      ) : (
        <p className="text-xs text-text-secondary">Aún no hay tareas esta semana.</p>
      )}

      {/* Days with tasks */}
      <div className="flex flex-col gap-4 max-h-[60vh] overflow-y-auto -m-1 p-1">
        {daysWithTasks.length === 0 && addingDay === null && (
          <p className="text-sm text-text-secondary py-4">
            <span aria-hidden="true" className="text-accent">* </span>
            Toca un día para agregar tareas.
          </p>
        )}

        {Array.from({ length: 7 }, (_, dayIndex) => {
          const tasks = getTasksForDay(dayIndex);
          const isAdding = addingDay === dayIndex;

          if (tasks.length === 0 && !isAdding) return null;

          return (
            <div key={dayIndex}>
              <p className="font-pixel text-base leading-5 text-accent mb-1.5">
                {DAY_NAMES[dayIndex]}
              </p>

              {tasks.length > 0 && (
                <ul className="flex flex-col gap-1 mb-2">
                  {tasks.map((task) => (
                    <li key={task.id} className="flex items-center gap-1">
                      {editingTask?.dayIndex === dayIndex && editingTask?.taskId === task.id ? (
                        <>
                          <div className="shrink-0 w-7 pointer-coarse:w-10" />
                          <input
                            autoFocus
                            type="text"
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            onKeyDown={handleEditKeyDown}
                            aria-label="Editar tarea"
                            className="pixel-input min-w-0 flex-1 px-2 py-1 pointer-coarse:py-2 text-sm"
                          />
                          <button
                            onClick={saveEdit}
                            aria-label="Guardar cambio"
                            className={`${iconButtonClass} text-accent hover:bg-dim`}
                          >
                            <PixelIcon name="check" />
                          </button>
                          <button
                            onClick={cancelEdit}
                            aria-label="Cancelar edición"
                            className={`${iconButtonClass} text-text-muted hover:text-text-primary hover:bg-dim`}
                          >
                            <PixelIcon name="close" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => toggleTask(dayIndex, task.id)}
                            aria-label={task.done ? `Desmarcar: ${task.text}` : `Marcar como hecha: ${task.text}`}
                            className={`${iconButtonClass} hover:bg-dim`}
                          >
                            <PixelCheck checked={task.done} color={track.color} />
                          </button>
                          <span
                            onClick={() => startEdit(dayIndex, task)}
                            className={`min-w-0 flex-1 break-words text-sm cursor-text hover:text-text-primary ${
                              task.done ? "pixel-strike text-text-muted" : "text-accent-soft"
                            }`}
                          >
                            {task.text}
                          </span>
                          <button
                            onClick={() => removeTask(dayIndex, task.id)}
                            className={`${iconButtonClass} text-text-muted hover:text-danger hover:bg-dim`}
                            aria-label={`Borrar «${task.text}»`}
                          >
                            <PixelIcon name="close" />
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {isAdding ? (
                <div className="flex gap-3 pr-1 pb-1">
                  <input
                    autoFocus
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => handleKeyDown(e, dayIndex)}
                    placeholder="Nueva tarea…"
                    aria-label={`Nueva tarea, ${DAY_NAMES[dayIndex]}`}
                    className="pixel-input min-w-0 flex-1 px-2 py-1.5 text-sm"
                  />
                  <button
                    onClick={() => addTask(dayIndex)}
                    disabled={!inputText.trim()}
                    className="pixel-btn pixel-btn-primary pixel-brackets shrink-0 px-2"
                  >
                    Agregar
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => { setAddingDay(dayIndex); setInputText(""); }}
                  aria-label={`Agregar tarea, ${DAY_NAMES[dayIndex]}`}
                  className="py-1 pointer-coarse:min-h-10 text-xs text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
                >
                  + agregar tarea
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Add task to a day that has no tasks yet */}
      {addingDay === null && (
        <div className="flex flex-wrap gap-3 pr-1 pb-1">
          {Array.from({ length: 7 }, (_, i) => i)
            .filter((i) => getTasksForDay(i).length === 0)
            .map((dayIndex) => (
              <button
                key={dayIndex}
                onClick={() => { setAddingDay(dayIndex); setInputText(""); }}
                aria-label={`Agregar tarea, ${DAY_NAMES[dayIndex]}`}
                className="pixel-btn pixel-btn-sm pixel-btn-quiet"
              >
                + {DAY_ABBR[dayIndex]}
              </button>
            ))}
        </div>
      )}

      {/* Footer */}
      <div className="flex flex-wrap gap-3 pt-3 pr-1 pb-1 border-t-2 border-border">
        <button
          onClick={() => { closeModal(); setTimeout(() => openEditTrackModal(track), 50); }}
          className="pixel-btn pixel-btn-quiet pixel-brackets flex-[1_1_auto]"
        >
          Editar track
        </button>
        <button
          onClick={closeModal}
          className="pixel-btn pixel-brackets flex-[1_1_auto]"
        >
          Cerrar
        </button>
      </div>
    </div>
  );
}
