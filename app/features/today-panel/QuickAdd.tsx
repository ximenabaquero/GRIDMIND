"use client";
import { useRef, useState } from "react";
import type { Cell, Track } from "@/app/lib/types";
import { normalizeTrackConfig } from "@/app/features/activity/activityLogic";
import { useUnsavedStore } from "@/app/features/activity/unsavedStore";
import { addTask, usePanelMemory } from "./panelActions";
import { cellOn, gridDayOf } from "./panelTasks";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { inputClass } from "./panelStyles";

interface QuickAddProps {
  /** The tracks a task can be added to: at least one. */
  tracks: readonly Track[];
  /** The cells of today's week, by id. */
  cells: Readonly<Record<string, Cell>>;
  todayKey: string;
}

/** A new task for today, without opening anything: its text and its track. The track
 *  stays chosen for the next one. */
export function QuickAdd({ tracks, cells, todayKey }: QuickAddProps) {
  const chosenId = usePanelMemory((s) => s.trackId);
  // Until one is chosen: the first one of tasks, as the scanner does.
  const track =
    tracks.find((t) => t.id === chosenId) ??
    tracks.find((t) => normalizeTrackConfig(t.config).kind === "task-based") ??
    tracks[0];
  const day = cellOn(cells, track.id, gridDayOf(todayKey));

  // A task that couldn't be saved comes back to the field, as in the activity modal: it is
  // the same store, so that modal doesn't offer it again once it is taken here.
  const unsaved = useUnsavedStore((s) => s.tasks[day.id])?.[0];
  // What the user typed; null while they haven't.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? unsaved?.text ?? "";
  const inputRef = useRef<HTMLInputElement>(null);

  const takeUnsaved = () => {
    if (typed === null && unsaved) useUnsavedStore.getState().dropTask(day.id, unsaved.id);
  };

  const add = () => {
    const clean = text.trim();
    if (!clean) return;
    takeUnsaved();
    setTyped(null);
    void addTask(track, day, clean);
    inputRef.current?.focus();
  };

  return (
    <div className="flex flex-col gap-1.5" data-quick-add>
      {/* The track on its own row, then the text and "[ + ]": in one row neither the
          track's name nor the placeholder fits. Its frame is the track's color. */}
      <select
        value={track.id}
        onChange={(e) => usePanelMemory.setState({ trackId: e.target.value })}
        aria-label="Track de la tarea"
        title={track.name}
        className="pixel-input pixel-select h-9 w-full min-w-0 pl-2 pointer-coarse:h-10"
        style={{ borderColor: track.color }}
      >
        {tracks.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <div className="flex gap-2 pr-1 pb-1">
        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => {
            takeUnsaved();
            setTyped(e.target.value);
          }}
          onBlur={() => {
            if (typed === "") setTyped(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) add();
          }}
          placeholder="Añadir tarea para hoy..."
          aria-label="Nueva tarea para hoy"
          className={`h-9 px-2 pointer-coarse:h-10 ${inputClass}`}
        />
        <button
          type="button"
          onClick={add}
          disabled={!text.trim()}
          aria-label={`Agregar tarea a ${track.name}`}
          title="Añadir tarea"
          className="pixel-btn pixel-btn-primary pixel-brackets h-9 min-h-0 shrink-0 gap-1 px-1.5 pointer-coarse:h-10"
        >
          <PixelIcon name="plus" />
        </button>
      </div>
      {typed === null && unsaved && (
        <p className="pixel-box pixel-box-danger break-words px-2 py-1 text-[11px] leading-4 text-text-secondary">
          No se guardó «{unsaved.text}». Agrégala de nuevo.
        </p>
      )}
    </div>
  );
}
