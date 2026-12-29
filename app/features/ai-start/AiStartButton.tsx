"use client";
import type { Cell, Item, TaskAiNotes, Track } from "@/app/lib/types";
import { hasAiAssist } from "@/app/lib/aiAssist";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { useAiStart } from "./aiStartStore";

interface AiStartButtonProps {
  track: Track;
  item: Item;
  /** The day the task is for, "YYYY-MM-DD". */
  dateKey: string;
  /** The tasks of that day in its track, this one among them. */
  dayItems: readonly Item[];
  /** That day of its track, as this list knows it: what the user leaves in the window is
   *  kept there, inside the task. */
  cell: Cell;
  /** For a list that keeps its own copy of the day: what the task keeps from now on. */
  onKeep?: (itemId: string, notes: TaskAiNotes | null) => void;
  /** The size and shape of the buttons it stands among. */
  className: string;
}

/** "Empezar con IA", among the actions of a task. Only in a track that asked for the help,
 *  and only while the task is to be done: there is nothing to start in one that is. */
export function AiStartButton({ track, item, dateKey, dayItems, cell, onKeep, className }: AiStartButtonProps) {
  if (!hasAiAssist(track) || item.done) return null;
  return (
    <button
      type="button"
      onClick={() =>
        useAiStart
          .getState()
          .start({ track, item, dateKey, others: dayItems.filter((other) => other.id !== item.id), cell, onKeep })
      }
      aria-label={`Empezar «${item.text}» con IA`}
      title="Empezar con IA"
      data-ai-start
      className={`${className} text-text-muted hover:bg-dim hover:text-accent`}
    >
      <PixelIcon name="sparkle" />
    </button>
  );
}
