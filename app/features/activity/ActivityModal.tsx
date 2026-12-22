"use client";
import { useMemo, useRef, useState } from "react";
import type { Track, Cell, Item } from "@/app/lib/types";
import { useUIStore } from "@/app/store/uiStore";
import { useGridStore } from "@/app/store/gridStore";
import { useSessionTimer } from "./useSessionTimer";
import { useCompleteActivity } from "./useCompleteActivity";
import { normalizeTrackConfig, hasReflectStep, metricInReflection, formatDuration, formatTime } from "./activityLogic";
import { TaskCapture } from "./TaskCapture";
import { SessionCapture } from "./SessionCapture";
import { ReflectForm } from "./ReflectForm";
import { ActionRow, type ActionSpec } from "./ActionRow";
import { PhaseTransition } from "./PhaseTransition";
import { ActivityHeader, BlockerHint, PrepareHint, SaveErrorNotice, SavedNotice } from "./ActivityStatus";
import { useConfirmFocus } from "./ConfirmPanel";
import { CloseSessionConfirm } from "./CloseSessionConfirm";
import { PendingItemsConfirm, usePendingItems } from "./PendingItemsConfirm";
import { ActiveSessionNotice, useBlockingSession } from "./ActiveSessionNotice";
import { UnmarkDayConfirm, UnmarkDayRow, useUnmarkDay } from "./UnmarkDay";

/** prepare: a session not started yet (task tracks open straight on capture).
 *  capture: the checklist, or the session in progress. reflect: rating and notes. */
type Step = "prepare" | "capture" | "reflect";

/** The activity of one cell, for every track type. This component only
 *  orchestrates: TaskCapture / SessionCapture / ReflectForm for each step,
 *  useCompleteActivity for saving, activityLogic for the rules (including
 *  the normalization of legacy track configs). */
export function ActivityModal({ track, cell }: { track: Track; cell: Cell }) {
  const config = useMemo(() => normalizeTrackConfig(track.config), [track.config]);
  const isTaskBased = config.kind === "task-based";
  const hasTimer = !isTaskBased && !!config.sessionMode?.hasTimer;
  const fields = config.reflectionFields;

  const { closeModal, requestCloseModal, closeConfirm, cancelCloseConfirm } = useUIStore();
  // Session timer: persisted (activeSessionStore), elapsed time derived from timestamps.
  const timer = useSessionTimer(cell);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const blocking = useBlockingSession(timer, hasTimer, startButtonRef);

  // A session left open (modal closed, page reloaded) resumes where it was.
  const [step, setStep] = useState<Step>(() => (isTaskBased || timer.isActive ? "capture" : "prepare"));
  const [items, setItems] = useState<Item[]>(cell.items ?? []);
  const activity = useCompleteActivity({ track, cell, config, timer, items });
  const view = activity.result === "idle" ? step : activity.result;
  // Done rule: completing a checklist with unchecked items asks first.
  const pending = usePendingItems({
    enabled: isTaskBased,
    items,
    setItems,
    reflect: () => setStep("reflect"),
    complete: activity.completeWith,
    saveProgress: activity.saveProgress,
  });
  const confirmingItems = pending.open && view === "capture";

  // The cell as stored now: the `cell` prop is from when the modal opened.
  const stored = useGridStore((s) => s.cells[cell.id]) ?? cell;
  const isDone = stored.status === "done";
  // A day completed by its tasks and left without any: saving empties it, it doesn't
  // complete it again as a day without tasks.
  const emptied = isTaskBased && isDone && items.length === 0 && !!stored.items?.length;
  // Offered on opening a done day, not in the middle of another session of it.
  const unmark = useUnmarkDay({ track, stored, items: isTaskBased ? items : undefined });
  const canUnmark = isDone && view === (isTaskBased ? "capture" : "prepare");
  const confirmingUnmark = unmark.confirming && canUnmark;
  const dimmed = closeConfirm || confirmingItems || confirmingUnmark;

  const contentRef = useRef<HTMLDivElement>(null);
  const keepSessionRef = useRef<HTMLButtonElement>(null);
  const mainActionRef = useRef<HTMLButtonElement>(null);
  useConfirmFocus(closeConfirm, keepSessionRef, contentRef);
  useConfirmFocus(confirmingItems, pending.primaryRef, contentRef, mainActionRef);
  useConfirmFocus(confirmingUnmark, unmark.primaryRef, contentRef, unmark.triggerRef);

  const startSession = () => {
    // Another cell's session (e.g. started in another tab) blocks it: the notice shows instead.
    if (hasTimer && !timer.start()) return;
    setStep("capture");
  };
  const discardSessionAndClose = () => {
    timer.reset();
    closeModal();
  };
  const addMore = () => {
    activity.reset();
    setStep(isTaskBased ? "capture" : "prepare");
  };

  const blocker = emptied ? null : activity.blocker;
  const busy = activity.saving || unmark.saving;
  const blocked = blocker !== null || busy;
  const saveLabel = activity.saving ? "Guardando…" : "Guardar";
  const skipLabel = fields.hasNotes ? "Guardar sin nota" : "Guardar sin valorar";
  const actions: Record<typeof view, (ActionSpec | false)[]> = {
    prepare: [
      { label: hasTimer ? "Iniciar cronómetro" : "Empezar", onClick: startSession, disabled: busy, ref: startButtonRef },
      { label: "Cerrar", onClick: closeModal, variant: "secondary" },
    ],
    capture: emptied
      ? [{ label: saveLabel, onClick: activity.saveProgress, disabled: blocked, ref: mainActionRef }]
      : hasReflectStep(config)
        ? [
            { label: "Continuar", onClick: () => pending.finish("reflect"), disabled: blocked, ref: mainActionRef },
            config.reflectionLevel === "optional" && {
              label: activity.saving ? "Guardando…" : skipLabel,
              onClick: () => pending.finish("save"),
              variant: "secondary",
              disabled: blocked,
            },
          ]
        : [{ label: saveLabel, onClick: () => pending.finish("save"), disabled: blocked, ref: mainActionRef }],
    reflect: [
      { label: saveLabel, onClick: activity.complete, disabled: blocked },
      { label: "Atrás", onClick: () => setStep("capture"), variant: "secondary", disabled: activity.saving },
    ],
    error: [
      { label: activity.saving ? "Guardando…" : "Reintentar", onClick: activity.retry, disabled: activity.saving || !activity.canRetry },
      { label: "Cerrar", onClick: requestCloseModal, variant: "secondary" },
    ],
    saved: [
      { label: "Cerrar", onClick: closeModal, variant: "success" },
      { label: "Añadir más", onClick: addMore, variant: "secondary" },
    ],
  };

  // The track icon is already in the modal title. Session time is shown only when the big
  // timer isn't on screen and the session has actually started (e.g. while reflecting).
  const doneItems = items.filter((item) => item.done).length;
  const headerStatus = isTaskBased
    ? items.length > 0 ? `${doneItems}/${items.length} hechas` : null
    : timer.elapsedSeconds > 0 && !(view === "capture" && hasTimer)
      ? formatDuration(timer.elapsedSeconds)
      : null;

  return (
    <div className="flex flex-col gap-4 w-full max-w-md">
      {/* Inert (and dimmed) while a confirmation is shown, so the running
          timer stays visible but can't be focused. */}
      <div
        ref={contentRef}
        inert={dimmed}
        className={`flex flex-col gap-4 transition-opacity duration-150 ${dimmed ? "opacity-40" : ""}`}
      >
        <ActivityHeader status={headerStatus} saved={view === "saved"} />

        <PhaseTransition phase={view} className="flex flex-col gap-3">
          {view === "prepare" && !blocking.session && <PrepareHint minDuration={config.sessionMode?.minDuration} />}
          {view === "capture" && isTaskBased && (
            <TaskCapture
              items={items}
              onChange={setItems}
              color={track.color}
              emptyHint={
                emptied
                  ? "Sin tareas, el día dejará de estar completado al guardar."
                  : config.taskMode?.mustHaveItems
                    ? null
                    : "Agrega tareas con + y márcalas al terminarlas, o guarda el día directamente."
              }
            />
          )}
          {view === "capture" && !isTaskBased && (
            <SessionCapture
              timer={timer}
              hasTimer={hasTimer}
              metric={
                fields.hasMetric
                  ? { label: fields.metricLabel, value: activity.draft.metric, onChange: activity.setMetric }
                  : undefined
              }
            />
          )}
          {view === "reflect" && (
            <ReflectForm
              fields={fields}
              showMetric={metricInReflection(config)}
              draft={activity.draft}
              onFeeling={activity.setFeeling}
              onNotes={activity.setNotes}
              onMetric={activity.setMetric}
            />
          )}
          {view === "error" && <SaveErrorNotice />}
          {view === "saved" && <SavedNotice kind={activity.savedKind} />}
        </PhaseTransition>

        {(view === "capture" || view === "reflect") && blocker && <BlockerHint message={blocker} />}
      </div>

      {/* Actions, or what replaces them: the close confirmation (see
          uiStore.requestCloseModal), the pending-items question, what to do with
          the record of a day being unmarked, or another cell's session in place
          of Start. */}
      {closeConfirm ? (
        <CloseSessionConfirm
          elapsedLabel={formatTime(timer.elapsedSeconds)}
          isRunning={timer.isRunning}
          keepRef={keepSessionRef}
          onKeep={closeModal}
          onDiscard={discardSessionAndClose}
          onBack={cancelCloseConfirm}
        />
      ) : confirmingItems ? (
        <PendingItemsConfirm {...pending.confirm} />
      ) : confirmingUnmark ? (
        <UnmarkDayConfirm {...unmark.confirm} />
      ) : view === "prepare" && blocking.session ? (
        <ActiveSessionNotice {...blocking} session={blocking.session} />
      ) : (
        <ActionRow phase={view} actions={actions[view]} />
      )}
      {canUnmark && !dimmed && <UnmarkDayRow {...unmark.row} disabled={activity.saving} />}
    </div>
  );
}
