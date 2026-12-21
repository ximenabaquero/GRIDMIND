"use client";
import { useMemo, useRef, useState } from "react";
import type { Track, Cell, Item } from "@/app/lib/types";
import { useUIStore } from "@/app/store/uiStore";
import { useSessionTimer } from "./useSessionTimer";
import { useCompleteActivity } from "./useCompleteActivity";
import { normalizeTrackConfig, hasReflectStep, metricInReflection, formatDuration, formatTime } from "./activityLogic";
import { TaskCapture } from "./TaskCapture";
import { SessionCapture } from "./SessionCapture";
import { ReflectForm } from "./ReflectForm";
import { ActionRow, type ActionSpec } from "./ActionRow";
import { PhaseTransition } from "./PhaseTransition";
import { ActivityHeader, BlockerHint, SaveErrorNotice, SavedNotice } from "./ActivityStatus";
import { CloseSessionConfirm, useCloseConfirmFocus } from "./CloseSessionConfirm";
import { ActiveSessionNotice, useBlockingSession } from "./ActiveSessionNotice";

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

  const contentRef = useRef<HTMLDivElement>(null);
  const keepSessionRef = useRef<HTMLButtonElement>(null);
  useCloseConfirmFocus(closeConfirm, keepSessionRef, contentRef);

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

  const blocked = activity.blocker !== null || activity.saving;
  const saveLabel = activity.saving ? "Guardando…" : "Guardar";
  const skipLabel = fields.hasNotes ? "Guardar sin nota" : "Guardar sin valorar";
  const actions: Record<typeof view, (ActionSpec | false)[]> = {
    prepare: [
      { label: hasTimer ? "Iniciar cronómetro" : "Empezar", onClick: startSession, ref: startButtonRef },
      { label: "Cerrar", onClick: closeModal, variant: "secondary" },
    ],
    capture: hasReflectStep(config)
      ? [
          { label: "Continuar", onClick: () => setStep("reflect"), disabled: blocked },
          config.reflectionLevel === "optional" && {
            label: activity.saving ? "Guardando…" : skipLabel,
            onClick: activity.complete,
            variant: "secondary",
            disabled: blocked,
          },
        ]
      : [{ label: saveLabel, onClick: activity.complete, disabled: blocked }],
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
  const minDuration = config.sessionMode?.minDuration;

  return (
    <div className="flex flex-col gap-4 w-full max-w-md">
      {/* Inert (and dimmed) while the close confirmation is shown, so the
          running timer stays visible but can't be focused. */}
      <div
        ref={contentRef}
        inert={closeConfirm}
        className={`flex flex-col gap-4 transition-opacity duration-150 ${closeConfirm ? "opacity-40" : ""}`}
      >
        <ActivityHeader status={headerStatus} saved={view === "saved"} />

        <PhaseTransition phase={view} className="flex flex-col gap-3">
          {view === "prepare" && !blocking.session && (
            <p className="text-sm text-text-muted">
              {minDuration
                ? `La sesión debe durar al menos ${formatDuration(minDuration)}.`
                : "Todo listo para empezar la sesión."}
            </p>
          )}
          {view === "capture" && isTaskBased && (
            <TaskCapture
              items={items}
              onChange={setItems}
              color={track.color}
              emptyHint={
                config.taskMode?.mustHaveItems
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
          {view === "saved" && <SavedNotice />}
        </PhaseTransition>

        {(view === "capture" || view === "reflect") && activity.blocker && (
          <BlockerHint message={activity.blocker} />
        )}
      </div>

      {/* Actions, or what replaces them: the close confirmation (see
          uiStore.requestCloseModal), or another cell's session in place of Start. */}
      {closeConfirm ? (
        <CloseSessionConfirm
          elapsedLabel={formatTime(timer.elapsedSeconds)}
          isRunning={timer.isRunning}
          keepRef={keepSessionRef}
          onKeep={closeModal}
          onDiscard={discardSessionAndClose}
          onBack={cancelCloseConfirm}
        />
      ) : view === "prepare" && blocking.session ? (
        <ActiveSessionNotice {...blocking} session={blocking.session} />
      ) : (
        <ActionRow phase={view} actions={actions[view]} />
      )}
    </div>
  );
}
