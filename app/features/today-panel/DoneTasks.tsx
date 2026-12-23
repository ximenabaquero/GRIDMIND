"use client";
import { useId, useState } from "react";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

/** How many lines are drawn at most: past that, the count next to them says the rest. */
export const MAX_DONE_LINES = 8;

export function doneLabel(count: number): string {
  return count === 1 ? "1 hecha" : `${count} hechas`;
}

interface DoneTasksProps {
  /** How many of today's tasks are done. */
  count: number;
  /** Their rows, for when they are shown again. */
  children: React.ReactNode;
  /** Shown from the start. */
  defaultOpen?: boolean;
}

/** Today's tasks that are done, out of the way of the ones still to do: a small green line
 *  each, under them. Pressing the lines shows those tasks again, as done, to uncheck or
 *  change one; pressing once more folds them back. */
export function DoneTasks({ count, children, defaultOpen = false }: DoneTasksProps) {
  const [open, setOpen] = useState(defaultOpen);
  const listId = useId();
  if (count === 0) return null;

  return (
    <div data-done-tasks className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={listId}
        // What it says to a screen reader starts with what it shows: "3 hechas".
        aria-label={`${doneLabel(count)} hoy`}
        title={open ? "Ocultar las hechas" : "Ver las hechas"}
        className="flex min-h-6 w-full items-center gap-2 py-0.5 text-left hover:bg-dim pointer-coarse:min-h-10"
      >
        <span aria-hidden="true" className="flex min-w-0 flex-1 flex-col gap-[3px]">
          {Array.from({ length: Math.min(count, MAX_DONE_LINES) }, (_, i) => (
            <span key={i} data-done-line className="block h-1 bg-done" />
          ))}
        </span>
        <span className="shrink-0 text-[11px] leading-4 text-done tabular-nums">{doneLabel(count)}</span>
        <PixelIcon name="arrowDown" className={`shrink-0 text-done ${open ? "-scale-y-100" : ""}`} />
      </button>
      <ul id={listId} className={open ? "flex flex-col gap-1" : "hidden"}>
        {children}
      </ul>
    </div>
  );
}
