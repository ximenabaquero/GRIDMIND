"use client";
import { useState } from "react";
import { formatDayAndMonth } from "@/app/features/calendar/dateLabels";
import { removeTask, renameTask, toggleTask, useTaskMoves } from "./panelActions";
import { addDays, formatOverdueDay } from "./panelTasks";
import type { PanelTask } from "./panelTasks";
import { iconButtonClass, inputClass, moveButtonClass } from "./panelStyles";

interface TaskRowProps {
  task: PanelTask;
  todayKey: string;
  /** Takes it to that day ("YYYY-MM-DD"). */
  onMove: (task: PanelTask, toDate: string) => void;
  /** Its place in a suggested order (1, 2, 3…), and why it goes there, if it was said. */
  order?: { position: number; reason: string };
}

/** A task of the panel, of today or of a day before, with everything that can be done
 *  to it right here: check it, edit its text, delete it and take it to another day.
 *  Its track is in the color of its edge and of its box, and in the icon.
 *  One of a day before can also be dragged to a day of its track in the grid. */
export function TaskRow({ task, todayKey, onMove, order }: TaskRowProps) {
  const { item, track } = task;
  const isOverdue = task.daysAgo > 0;
  // The text being typed while the task is edited. `returned`: it couldn't be saved and
  // came back by itself.
  const [draft, setDraft] = useState<{ text: string; returned?: boolean } | null>(null);
  const isDragged = useTaskMoves((s) => s.dragged?.item.id === item.id && s.dragged.cell.id === task.cell.id);
  const { startDrag, endDrag } = useTaskMoves.getState();
  // A touch screen can't drag it (and neither can the keyboard): Hoy and Mañana do it.
  const canDrag = isOverdue && draft === null;

  const saveDraft = async () => {
    const text = draft?.text.trim();
    if (!text) return;
    setDraft(null);
    if (text === item.text) return;
    // Back to the field with what was typed, unless it was opened again meanwhile.
    if (!(await renameTask(task, text))) setDraft((current) => current ?? { text, returned: true });
  };

  return (
    <li
      draggable={canDrag}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", item.text);
        startDrag(task);
      }}
      onDragEnd={endDrag}
      data-panel-task={item.id}
      className={`rounded-lg border-l-2 bg-white/3 py-1 pl-1 pr-1 transition-opacity ${isDragged ? "opacity-40" : ""} ${
        canDrag ? "pointer-fine:cursor-grab pointer-fine:active:cursor-grabbing" : ""
      }`}
      style={{ borderLeftColor: track.color }}
    >
      <div className="flex items-start gap-1">
        {order && (
          <span
            aria-hidden="true"
            data-order-position
            className="mt-1 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-violet-500/25 px-1 text-[11px] font-bold leading-none text-violet-200 tabular-nums pointer-coarse:mt-2.5"
          >
            {order.position}
          </span>
        )}
        {/* The box stays small; the button around it is what gets tapped. */}
        <button
          type="button"
          onClick={() => void toggleTask(task)}
          aria-label={item.done ? `Desmarcar: ${item.text}` : `Marcar como hecha: ${item.text}`}
          className={`${iconButtonClass} hover:bg-white/5`}
        >
          <span
            aria-hidden="true"
            className="flex h-4 w-4 items-center justify-center rounded border transition-colors"
            style={{ backgroundColor: item.done ? track.color : "transparent", borderColor: item.done ? track.color : `${track.color}aa` }}
          >
            {item.done && (
              <svg viewBox="0 0 10 10" fill="none" className="h-2.5 w-2.5">
                <path d="M2 5.5L4 7.5L8 3" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
        </button>

        {draft === null ? (
          <>
            <span aria-hidden="true" title={track.name} className="mt-1.5 shrink-0 text-sm leading-none pointer-coarse:mt-3">
              {track.icon}
            </span>
            <span className="sr-only">{track.name}:</span>
            <span
              onClick={() => setDraft({ text: item.text })}
              className={`min-w-0 flex-1 cursor-text self-center break-words py-0.5 text-sm leading-snug transition-colors ${
                item.done ? "text-text-muted line-through" : "text-text-primary"
              }`}
            >
              {item.text}
            </span>
            {isOverdue && (
              <span
                title={formatDayAndMonth(task.dateKey)}
                className="mt-1 shrink-0 whitespace-nowrap rounded-full bg-white/8 px-1.5 py-0.5 text-[11px] leading-none text-text-secondary pointer-coarse:mt-3"
              >
                {formatOverdueDay(task.dateKey, todayKey)}
              </span>
            )}
          </>
        ) : (
          <>
            <input
              type="text"
              value={draft.text}
              // A text that comes back must not take the focus from another field.
              autoFocus={!draft.returned}
              aria-label="Editar tarea"
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) void saveDraft();
                if (e.key === "Escape") setDraft(null);
              }}
              className={`px-2 py-0.5 pointer-coarse:py-2 ${inputClass}`}
            />
            <button
              type="button"
              onClick={() => void saveDraft()}
              aria-label="Guardar cambio"
              className={`${iconButtonClass} text-emerald-400 hover:bg-emerald-400/10`}
            >
              ✓
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              aria-label="Cancelar edición"
              className={`${iconButtonClass} text-text-muted hover:bg-white/5 hover:text-text-secondary`}
            >
              ✕
            </button>
          </>
        )}
      </div>

      {order?.reason && draft === null && (
        <p data-order-reason className="pb-0.5 pl-8 pr-1 text-[11px] leading-snug text-text-secondary pointer-coarse:pl-11">
          {order.reason}
        </p>
      )}

      {draft === null && (
        <div className="flex items-center gap-1 pl-8 pointer-coarse:pl-11">
          {isOverdue && (
            <button
              type="button"
              onClick={() => onMove(task, todayKey)}
              aria-label={`Mover «${item.text}» a hoy`}
              className={moveButtonClass}
            >
              Hoy
            </button>
          )}
          {/* A checked task has nothing left to do another day. */}
          {!item.done && (
            <button
              type="button"
              onClick={() => onMove(task, addDays(todayKey, 1))}
              aria-label={`Mover «${item.text}» a mañana`}
              className={moveButtonClass}
            >
              Mañana
            </button>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setDraft({ text: item.text })}
            aria-label={`Editar «${item.text}»`}
            className={`${iconButtonClass} text-text-muted hover:bg-white/5 hover:text-text-secondary`}
          >
            ✎
          </button>
          <button
            type="button"
            onClick={() => void removeTask(task)}
            aria-label={`Borrar «${item.text}»`}
            className={`${iconButtonClass} text-text-muted hover:bg-white/5 hover:text-red-400`}
          >
            ✕
          </button>
        </div>
      )}
    </li>
  );
}
