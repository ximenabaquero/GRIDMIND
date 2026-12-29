"use client";
import { useEffect, useRef, useState, KeyboardEvent } from "react";
import type { Track, Task } from "@/app/lib/types";
import { DAY_ABBR, DAY_NAMES } from "@/app/features/calendar/dateLabels";
import { isTaskTrack, repeatOf, repeatsOf, weekDateKeys } from "@/app/lib/repeats";
import { getTodayLocal } from "@/app/lib/today";
import { SAVE_TASKS_ERROR, useGridStore } from "@/app/store/gridStore";
import { useTrackStore } from "@/app/store/trackStore";
import { useUIStore } from "@/app/store/uiStore";
import { toast } from "@/app/store/toastStore";
import { nanoid } from "@/app/lib/nanoid";
import { PixelCheck } from "@/app/components/pixel/PixelCheck";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { FilesButton, TaskFiles } from "@/app/features/task-files/TaskFiles";
import { AiStartButton } from "@/app/features/ai-start/AiStartButton";
import { keepsFiles } from "@/app/features/task-files/fileActions";
import { taskDeleted } from "@/app/features/task-trash/trashStore";
import { RepeatForm } from "./RepeatForm";
import { RepeatSection } from "./RepeatSection";
import { StopRepeat } from "./StopRepeat";
import { changeRepeat, startRepeat } from "./repeatActions";
import { describeDays } from "./repeatLabels";

/** The ✓ and ✕ of each task: a comfortable size to tap on touch screens. */
const iconButtonClass =
  "shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center";

interface TrackTasksModalProps {
  track: Track;
  weekId: string;
}

export function TrackTasksModal({ track: opened, weekId }: TrackTasksModalProps) {
  const { cells, saveTasks } = useGridStore();
  const { closeModal, openEditTrackModal } = useUIStore();
  // The track as it is now: its tasks "en bucle" change while this modal is open.
  const track = useTrackStore((s) => s.tracks.find((t) => t.id === opened.id)) ?? opened;
  const canRepeat = isTaskTrack(track);
  const rules = repeatsOf(track);
  /** The rule a task belongs to: the one that gave it, or the one made from it. */
  const ruleOf = (task: Task, dayIndex: number) => {
    const from = repeatOf(task.id);
    return (
      rules.find((rule) => rule.id === from?.ruleId) ??
      // The one made from it is called as the rule is, or as the rule was before a change.
      rules.find((rule) => (rule.text === task.text || rule.was?.includes(task.text)) && rule.days.includes(dayIndex))
    );
  };

  const [addingDay, setAddingDay] = useState<number | null>(null);
  const [inputText, setInputText] = useState("");
  const [editingTask, setEditingTask] = useState<{ dayIndex: number; taskId: string } | null>(null);
  const [editText, setEditText] = useState("");
  // The task whose days are being picked, to put it "en bucle" or to change its rule.
  const [repeating, setRepeating] = useState<{ dayIndex: number; taskId: string } | null>(null);
  // The task whose loop is about to be stopped: the question shows under it.
  const [stoppingLoop, setStoppingLoop] = useState<{ dayIndex: number; taskId: string } | null>(null);
  // The task whose files are open.
  const [filesFor, setFilesFor] = useState<{ dayIndex: number; taskId: string } | null>(null);

  // Today, when it is in this week: the window opens with it in sight, not on Monday.
  const todayKey = getTodayLocal().dateKey;
  const dateKeys = weekDateKeys(weekId);
  const todayIndex = dateKeys.indexOf(todayKey);
  // The days behind with everything done start as one line each: they were what stood
  // between the top of the window and today. Decided once, as the window opens: a day
  // completed here doesn't fold under the hand.
  const [folded, setFolded] = useState<ReadonlySet<number>>(() => {
    const days = new Set<number>();
    dateKeys.forEach((dateKey, dayIndex) => {
      const tasks = cells[`${opened.id}_${weekId}_${dayIndex}`]?.items ?? [];
      if (dateKey < todayKey && tasks.length > 0 && tasks.every((task) => task.done)) days.add(dayIndex);
    });
    return days;
  });
  const unfold = (dayIndex: number) =>
    setFolded((days) => {
      const next = new Set(days);
      next.delete(dayIndex);
      return next;
    });
  const todayRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only as far as it takes to see it: what is above (the loops, the days before) stays
    // in sight when it fits.
    todayRef.current?.scrollIntoView({ block: "nearest" });
  }, []);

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
      const index = tasks.findIndex((t) => t.id === taskId);
      const task = tasks[index];
      if (keepsFiles(task)) return;
      const updated = tasks.filter((t) => t.id !== taskId);
      await saveTasks(track.id, dayIndex, updated);
      if (task) taskDeleted({ trackId: track.id, weekId, dayIndex }, task, index);
    } catch {
      toast.error(SAVE_TASKS_ERROR);
    }
  };

  const startEdit = (dayIndex: number, task: Task) => {
    setEditingTask({ dayIndex, taskId: task.id });
    setEditText(task.text);
  };

  /** Another text for a task, with a toast if it can't be saved. */
  const renameTask = async (dayIndex: number, taskId: string, text: string) => {
    try {
      const updated = getTasksForDay(dayIndex).map((t) => (t.id === taskId ? { ...t, text } : t));
      await saveTasks(track.id, dayIndex, updated);
    } catch {
      toast.error(SAVE_TASKS_ERROR);
    }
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
    // What is scrolled into view stops above the fixed foot, which is taller on a phone
    // (its two buttons, one over the other).
    <div className="flex flex-col gap-4 **:scroll-mb-24 max-sm:**:scroll-mb-40">
      {/* Summary */}
      {totalCount > 0 ? (
        <p className="text-xs text-text-secondary">
          {pendingCount} {pendingCount === 1 ? "pendiente" : "pendientes"} · {doneCount}{" "}
          {doneCount === 1 ? "hecha" : "hechas"} esta semana
        </p>
      ) : (
        <p className="text-xs text-text-secondary">Aún no hay tareas esta semana.</p>
      )}

      {canRepeat && <RepeatSection track={track} />}

      {/* Days with tasks */}
      <div className="flex flex-col gap-4">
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

          const isToday = dayIndex === todayIndex;
          if (folded.has(dayIndex) && !isAdding) {
            return (
              <button
                key={dayIndex}
                type="button"
                onClick={() => unfold(dayIndex)}
                aria-expanded={false}
                title="Ver las tareas de ese día"
                data-day-folded={dayIndex}
                className="flex w-full items-center gap-2 py-0.5 pointer-coarse:min-h-10 text-left hover:bg-dim"
              >
                <PixelIcon name="arrowRight" className="shrink-0 text-done" />
                <span className="font-pixel text-base leading-5 text-text-secondary">{DAY_NAMES[dayIndex]}</span>
                <span className="text-xs text-done tabular-nums">
                  {tasks.length} {tasks.length === 1 ? "hecha" : "hechas"}
                </span>
              </button>
            );
          }

          return (
            <div key={dayIndex} ref={isToday ? todayRef : undefined} data-day={dayIndex} data-today={isToday || undefined}>
              <p className="font-pixel text-base leading-5 text-accent mb-1.5">
                {DAY_NAMES[dayIndex]}
                {isToday && <span className="ml-2 font-sans text-xs text-text-secondary">hoy</span>}
              </p>

              {tasks.length > 0 && (
                <ul className="flex flex-col gap-1 mb-2">
                  {tasks.map((task) => {
                    const rule = canRepeat ? ruleOf(task, dayIndex) : undefined;
                    const isRepeating = repeating?.dayIndex === dayIndex && repeating.taskId === task.id;
                    const showsFiles = filesFor?.dayIndex === dayIndex && filesFor.taskId === task.id;
                    const cell = cells[`${track.id}_${weekId}_${dayIndex}`];
                    return (
                    <li key={task.id}>
                      <div className="flex items-center gap-1">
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
                            title="Guardar"
                            className={`${iconButtonClass} text-accent hover:bg-dim`}
                          >
                            <PixelIcon name="check" />
                          </button>
                          <button
                            onClick={cancelEdit}
                            aria-label="Cancelar edición"
                            title="Cancelar"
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
                            title={task.done ? "Desmarcar" : "Marcar como hecha"}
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
                          {canRepeat && (
                            <button
                              onClick={() => {
                                setStoppingLoop(null);
                                setRepeating(isRepeating ? null : { dayIndex, taskId: task.id });
                              }}
                              aria-expanded={isRepeating}
                              aria-label={
                                rule
                                  ? `En bucle, ${describeDays(rule.days)}: cambiar «${task.text}»`
                                  : `Repetir «${task.text}»`
                              }
                              title={rule ? `En bucle: ${describeDays(rule.days)}` : "Repetir cada semana"}
                              data-repeat-toggle={rule ? "on" : "off"}
                              // Lit, it also has a frame: the two colours alone are hard to tell apart.
                              className={`${iconButtonClass} hover:bg-dim ${
                                rule
                                  ? "text-accent shadow-[inset_0_0_0_2px_var(--accent)]"
                                  : "text-text-muted hover:text-text-primary"
                              }`}
                            >
                              <PixelIcon name="repeat" />
                            </button>
                          )}
                          {cell && (
                            <AiStartButton
                              track={track}
                              item={task}
                              dateKey={dateKeys[dayIndex]}
                              dayItems={tasks}
                              cell={cell}
                              className={iconButtonClass}
                            />
                          )}
                          {cell && (
                            <FilesButton
                              item={task}
                              open={showsFiles}
                              onToggle={() => setFilesFor(showsFiles ? null : { dayIndex, taskId: task.id })}
                              className={iconButtonClass}
                            />
                          )}
                          <button
                            onClick={() => removeTask(dayIndex, task.id)}
                            className={`${iconButtonClass} text-text-muted hover:text-danger hover:bg-dim`}
                            aria-label={`Borrar «${task.text}»`}
                            title="Borrar"
                          >
                            <PixelIcon name="trash" />
                          </button>
                        </>
                      )}
                      </div>
                      {isRepeating && (
                        <div className="mt-1 mb-2 ml-7 pointer-coarse:ml-0">
                          <RepeatForm
                            // A task or a rule renamed meanwhile opens the form again with what it is now.
                            key={rule ? `${rule.text}/${rule.days.join("")}` : task.text}
                            title={rule ? `Cambiar «${rule.text}»` : `Repetir «${task.text}» cada semana`}
                            initial={rule ? { text: rule.text, days: rule.days } : { text: task.text, days: [dayIndex] }}
                            onSave={async (draft) => {
                              const ok = rule
                                ? await changeRepeat(track.id, rule.id, draft)
                                : await startRepeat(track, draft, { weekId, dayIndex });
                              if (!ok) return false;
                              // The task it was made from stands for the one of its day: it takes the rule's text.
                              if (!rule && draft.text !== task.text) await renameTask(dayIndex, task.id, draft.text);
                              setRepeating(null);
                              return true;
                            }}
                            onCancel={() => setRepeating(null)}
                            // A task that is already en bucle: the form can also stop its loop.
                            onStop={
                              rule
                                ? () => {
                                    setRepeating(null);
                                    setStoppingLoop({ dayIndex, taskId: task.id });
                                  }
                                : undefined
                            }
                          />
                        </div>
                      )}
                      {rule && stoppingLoop?.dayIndex === dayIndex && stoppingLoop.taskId === task.id && (
                        <div className="mt-1 mb-2 ml-7 pointer-coarse:ml-0">
                          <StopRepeat trackId={track.id} rule={rule} onClose={() => setStoppingLoop(null)} />
                        </div>
                      )}
                      {showsFiles && cell && (
                        <div className="mt-1 mb-2 ml-7 pointer-coarse:ml-0">
                          <TaskFiles cell={cell} item={task} />
                        </div>
                      )}
                    </li>
                    );
                  })}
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
                {dayIndex === todayIndex ? " · hoy" : ""}
              </button>
            ))}
        </div>
      )}

      {/* Footer: stays in sight while the days scroll under it. */}
      <div className="sticky -bottom-3 -mx-3 -mb-3 flex flex-wrap gap-3 border-t-2 border-border bg-black px-3 pt-3 pb-4">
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
