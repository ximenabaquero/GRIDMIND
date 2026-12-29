"use client";
import { useState } from "react";
import { PixelCheck } from "@/app/components/pixel/PixelCheck";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import { formatDayAndMonth } from "@/app/features/calendar/dateLabels";
import { FilesButton, TaskFiles } from "@/app/features/task-files/TaskFiles";
import { AiStartButton } from "@/app/features/ai-start/AiStartButton";
import { removeTask, renameTask, toggleTask, useTaskMoves } from "./panelActions";
import { mayToggle } from "./toggleGuard";
import { addDays, formatOverdueDay } from "./panelTasks";
import type { PanelTask } from "./panelTasks";
import { checkButtonClass, iconButtonClass, inputClass, moveButtonClass } from "./panelStyles";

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
 *  Its track is in the color of its edge and of its "[X]", and in the icon.
 *  One of a day before can also be dragged to a day of its track in the grid.
 *
 *  Three columns: the "[ ]", the icon, and the text with its line of actions under it. With a
 *  mouse the "[ ]" and the icon stand beside both lines, so a task is as tall as its text
 *  plus that line. On a touch screen the actions take the whole width instead, from under
 *  the "[ ]", to have room for buttons that are 40px to tap. */
export function TaskRow({ task, todayKey, onMove, order }: TaskRowProps) {
  const { item, track } = task;
  const isOverdue = task.daysAgo > 0;
  // The text being typed while the task is edited. `returned`: it couldn't be saved and
  // came back by itself.
  const [draft, setDraft] = useState<{ text: string; returned?: boolean } | null>(null);
  const [showsFiles, setShowsFiles] = useState(false);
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
      // On a touch screen the "[ ]" and the first action are one above the other, each 40px
      // to tap: the paddings and the margin of the actions keep those areas apart.
      className={`grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-1.5 border-l-4 py-0.5 pr-0.5 pl-1 pointer-coarse:py-[3px] ${
        isDragged ? "opacity-40" : ""
      } ${canDrag ? "pointer-fine:cursor-grab pointer-fine:active:cursor-grabbing" : ""}`}
      style={{ borderLeftColor: track.color }}
    >
      <div
        className={`col-start-1 row-start-1 flex items-center gap-1.5 ${
          // Beside the icon (32px), or beside the field while the text is edited.
          draft === null ? "row-span-3 mt-1 self-start pointer-coarse:row-span-1 pointer-coarse:row-start-1 pointer-coarse:mt-0" : "self-center"
        }`}
      >
        {order && (
          <span
            aria-hidden="true"
            data-order-position
            className="font-pixel flex h-6 min-w-4 shrink-0 items-center justify-center text-base leading-5 text-accent tabular-nums pointer-coarse:h-8"
          >
            {order.position}
          </span>
        )}
        {/* The "[ ]" stays small; the button around it is what gets tapped. */}
        <button
          type="button"
          onClick={(e) => {
            // Not the second click of a double click: by then another task is under the pointer.
            if (mayToggle(e.timeStamp)) void toggleTask(task);
          }}
          // While its text is being typed: checking it moves the row, and what was typed would be lost.
          disabled={draft !== null}
          aria-label={item.done ? `Desmarcar: ${item.text}` : `Marcar como hecha: ${item.text}`}
          title={item.done ? "Desmarcar" : "Marcar como hecha"}
          className={`${checkButtonClass} hover:bg-dim disabled:opacity-40`}
        >
          <PixelCheck checked={item.done} color={track.color} />
        </button>
      </div>

      {draft === null ? (
        <>
          <span
            aria-hidden="true"
            title={track.name}
            className="col-start-2 row-start-1 row-span-3 flex shrink-0 self-start pointer-coarse:row-span-1 pointer-coarse:row-start-1"
          >
            <TrackIcon track={track} />
          </span>
          <span className="sr-only">{track.name}:</span>
          {/* The text and, in a track that asked for it, "Empezar con IA" at the end of its
              first line: the line of actions under it has no room for one more button. */}
          <div className="col-start-3 row-start-1 flex min-w-0 items-start gap-1 self-center">
            <span
              onClick={() => setDraft({ text: item.text })}
              className={`min-w-0 flex-1 cursor-text break-words text-sm leading-5 ${
                item.done ? "pixel-strike text-text-muted line-through" : "text-text-primary"
              }`}
            >
              {item.text}
            </span>
            <AiStartButton
              track={track}
              item={item}
              dateKey={task.dateKey}
              dayItems={task.cell.items ?? []}
              cell={task.cell}
              // As tall as a line of the text, so the task is no taller for having it.
              className={`${iconButtonClass} -my-0.5`}
            />
          </div>

          {order?.reason && (
            <p
              data-order-reason
              className="rpg-line col-start-3 row-start-2 pr-1 pb-0.5 text-[11px] leading-4 text-text-secondary"
            >
              {order.reason}
            </p>
          )}

          {/* One line: the day it was for, where to take it, and at the end edit and delete. */}
          <div className="col-start-3 row-start-3 flex flex-wrap items-center gap-1 pointer-coarse:col-span-3 pointer-coarse:col-start-1 pointer-coarse:mt-2.5 pointer-coarse:pl-[9px]">
            {isOverdue && (
              <span
                data-task-day
                title={formatDayAndMonth(task.dateKey)}
                // As wide as the longest ("Mié 16"): the buttons after it line up down the list.
                className="w-[52px] shrink-0 whitespace-nowrap bg-dim text-center text-[11px] leading-5 text-text-secondary"
              >
                {formatOverdueDay(task.dateKey, todayKey)}
              </span>
            )}
            {isOverdue && (
              <button
                type="button"
                onClick={() => onMove(task, todayKey)}
                aria-label={`Mover «${item.text}» a hoy`}
                className={`w-8 pointer-coarse:w-10 ${moveButtonClass}`}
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
                className={`w-[52px] pointer-coarse:w-14 ${moveButtonClass}`}
              >
                Mañana
              </button>
            )}
            <span className="flex-1" />
            <FilesButton
              item={item}
              open={showsFiles}
              onToggle={() => setShowsFiles(!showsFiles)}
              className={iconButtonClass}
            />
            <button
              type="button"
              onClick={() => setDraft({ text: item.text })}
              aria-label={`Editar «${item.text}»`}
              title="Editar"
              className={`${iconButtonClass} text-text-muted hover:bg-dim hover:text-text-primary`}
            >
              <PixelIcon name="pencil" />
            </button>
            <button
              type="button"
              onClick={() => void removeTask(task)}
              aria-label={`Borrar «${item.text}»`}
              title="Borrar"
              className={`${iconButtonClass} text-text-muted hover:bg-dim hover:text-danger`}
            >
              <PixelIcon name="trash" />
            </button>
          </div>

          {showsFiles && (
            <div className="col-span-3 col-start-1 row-start-4 mt-1.5 mb-1">
              <TaskFiles cell={task.cell} item={item} />
            </div>
          )}
        </>
      ) : (
        <div className="col-span-2 col-start-2 row-start-1 flex items-center gap-1.5">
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
            className={`h-8 px-2 pointer-coarse:h-10 ${inputClass}`}
          />
          <button
            type="button"
            onClick={() => void saveDraft()}
            aria-label="Guardar cambio"
            title="Guardar"
            className={`${iconButtonClass} text-accent hover:bg-dim hover:text-text-primary`}
          >
            <PixelIcon name="check" />
          </button>
          <button
            type="button"
            onClick={() => setDraft(null)}
            aria-label="Cancelar edición"
            title="Cancelar"
            className={`${iconButtonClass} text-text-muted hover:bg-dim hover:text-text-primary`}
          >
            <PixelIcon name="close" />
          </button>
        </div>
      )}
    </li>
  );
}
