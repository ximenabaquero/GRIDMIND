"use client";
import { useEffect, useRef, useState } from "react";
import type { Cell, Track, TrackConfig } from "@/app/lib/types";
import { isFutureDay } from "@/app/lib/today";
import { weekDateKeys } from "@/app/lib/repeats";
import { useUIStore } from "@/app/store/uiStore";
import { useGridStore } from "@/app/store/gridStore";
import { describeTaskDay, hasReflectStep } from "./activityLogic";
import { taskDayActions } from "./taskDay";
import { useUnsavedStore } from "./unsavedStore";
import { ActionRow } from "./ActionRow";
import { ActivityHeader } from "./ActivityStatus";
import { TaskCapture } from "./TaskCapture";
import { TaskReflection } from "./TaskReflection";
import { UnmarkDayRow } from "./UnmarkDay";

/** A day of a task track. There is nothing to save here: every action is stored on its own
 *  (taskDay.ts) and the day shown is always the one in the store, so closing never loses
 *  or changes anything. */
export function TaskActivity({ track, config, cell }: { track: Track; config: TrackConfig; cell: Cell }) {
  const { closeModal, closeConfirm } = useUIStore();

  // The `cell` prop is from when the modal opened. The store may stop holding the day for a
  // while (its week is loading again): the last one seen is still the right one.
  const live = useGridStore((s) => s.cells[cell.id]);
  const [seen, setSeen] = useState(cell);
  if (live && live !== seen) setSeen(live);
  const day = live ?? seen;
  const saving = useGridStore((s) => !!s.savingCells[cell.id]);

  const unsaved = useUnsavedStore((s) => s.tasks[cell.id]) ?? [];
  const dropTask = useUnsavedStore((s) => s.dropTask);
  const actions = taskDayActions(track, config, day);

  const closeRef = useRef<HTMLButtonElement>(null);
  /** For the buttons that go away when used: the focus moves to one that stays. */
  const andKeepFocus = (action: () => Promise<boolean>) => () => {
    closeRef.current?.focus();
    void action();
  };

  // A session can only be here if the track was one of sessions when it started. There is
  // nothing to ask about it in a list of tasks: it goes on in the background.
  useEffect(() => {
    if (closeConfirm) closeModal();
  }, [closeConfirm, closeModal]);

  const items = day.items ?? [];
  const isDone = day.status === "done";
  const { canMark, hint } = describeTaskDay(config, day, isFutureDay(day));

  return (
    <div className="flex flex-col gap-4 w-full max-w-md">
      <ActivityHeader
        status={items.length > 0 ? `${items.filter((item) => item.done).length}/${items.length} hechas` : "Sin tareas"}
        saving={saving}
      />
      <TaskCapture
        items={items}
        day={{ track, dateKey: weekDateKeys(day.weekId)[day.dayIndex], cell: day }}
        color={track.color}
        unsaved={unsaved}
        onTakeUnsaved={(id) => dropTask(cell.id, id)}
        actions={actions}
      />
      {hasReflectStep(config) && (
        <TaskReflection track={track} config={config} cell={day} onSave={actions.saveNote} />
      )}
      {/* Always there, so that a screen reader says it when it changes. */}
      <p role="status" className={hint ? "text-xs text-text-secondary" : "sr-only"}>
        {hint ?? (isDone ? "Día completado" : "")}
      </p>
      <ActionRow
        phase="tasks"
        actions={[
          canMark && { key: "mark", label: "Marcar día como hecho", onClick: andKeepFocus(actions.markDone) },
          { key: "close", label: "Cerrar", onClick: closeModal, variant: "secondary", ref: closeRef },
        ]}
      />
      {isDone && <UnmarkDayRow onUnmark={andKeepFocus(actions.unmark)} />}
    </div>
  );
}
