"use client";
import { useMemo, useRef, useState } from "react";
import type { Track, Cell, TrackConfig } from "@/app/lib/types";
import { useUIStore } from "@/app/store/uiStore";
import { useGridStore } from "@/app/store/gridStore";
import { useSessionTimer } from "./useSessionTimer";
import { useCompleteActivity } from "./useCompleteActivity";
import { normalizeTrackConfig, hasReflectStep, formatDuration, formatTime } from "./activityLogic";
import { TaskActivity } from "./TaskActivity";
import { SessionCapture } from "./SessionCapture";
import { ReflectForm } from "./ReflectForm";
import { ActionRow, type ActionSpec } from "./ActionRow";
import { PhaseTransition } from "./PhaseTransition";
import { ActivityHeader, BlockerHint, PrepareHint, SaveErrorNotice, SavedNotice } from "./ActivityStatus";
import { useConfirmFocus } from "./ConfirmPanel";
import { CloseSessionConfirm } from "./CloseSessionConfirm";
import { ActiveSessionNotice, useBlockingSession } from "./ActiveSessionNotice";
import { UnmarkDayConfirm, UnmarkDayRow, useUnmarkDay } from "./UnmarkDay";

/** The activity of one cell: a list of tasks, or a session. */
export function ActivityModal({ track, cell }: { track: Track; cell: Cell }) {
  // Legacy track configs are normalized here (activityLogic).
  const config = useMemo(() => normalizeTrackConfig(track.config), [track.config]);
  const Activity = config.kind === "task-based" ? TaskActivity : SessionActivity;
  return <Activity track={track} config={config} cell={cell} />;
}

/** prepare: not started yet. capture: in progress. reflect: rating and notes. */
type Step = "prepare" | "capture" | "reflect";

/** A session of practice. This component only orchestrates: SessionCapture and
 *  ReflectForm for each step, useCompleteActivity for saving, activityLogic for
 *  the rules. */
function SessionActivity({ track, config, cell }: { track: Track; config: TrackConfig; cell: Cell }) {
  const hasTimer = !!config.sessionMode?.hasTimer;
  const fields = config.reflectionFields;

  const { closeModal, requestCloseModal, closeConfirm, cancelCloseConfirm } = useUIStore();
  // Session timer: persisted (activeSessionStore), elapsed time derived from timestamps.
  const timer = useSessionTimer(cell);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const blocking = useBlockingSession(timer, hasTimer, startButtonRef);

  // A session left open (modal closed, page reloaded) resumes where it was.
  const [step, setStep] = useState<Step>(() => (timer.isActive ? "capture" : "prepare"));
  const activity = useCompleteActivity({ track, cell, config, timer });
  const view = activity.result === "idle" ? step : activity.result;

  // The cell as stored now: the `cell` prop is from when the modal opened.
  const stored = useGridStore((s) => s.cells[cell.id]) ?? cell;
  // Offered on opening a done day, not in the middle of another session of it.
  const unmark = useUnmarkDay({ track, stored });
  const canUnmark = stored.status === "done" && view === "prepare";
  const confirmingUnmark = unmark.confirming && canUnmark;
  const dimmed = closeConfirm || confirmingUnmark;

  const contentRef = useRef<HTMLDivElement>(null);
  const keepSessionRef = useRef<HTMLButtonElement>(null);
  useConfirmFocus(closeConfirm, keepSessionRef, contentRef);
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
    setStep("prepare");
  };

  const { blocker } = activity;
  const busy = activity.saving || unmark.saving;
  const blocked = blocker !== null || busy;
  const saveLabel = activity.saving ? "Guardando…" : "Guardar";
  const skipLabel = fields.hasNotes ? "Guardar sin nota" : "Guardar sin valorar";
  const actions: Record<typeof view, (ActionSpec | false)[]> = {
    prepare: [
      { label: hasTimer ? "Iniciar cronómetro" : "Empezar", onClick: startSession, disabled: busy, ref: startButtonRef },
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
  const headerStatus =
    timer.elapsedSeconds > 0 && !(view === "capture" && hasTimer) ? formatDuration(timer.elapsedSeconds) : null;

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
          {view === "capture" && (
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
              showMetric={false} // taken during the session
              draft={activity.draft}
              onFeeling={activity.setFeeling}
              onNotes={activity.setNotes}
              onMetric={activity.setMetric}
            />
          )}
          {view === "error" && <SaveErrorNotice />}
          {view === "saved" && <SavedNotice />}
        </PhaseTransition>

        {(view === "capture" || view === "reflect") && blocker && <BlockerHint message={blocker} />}
      </div>

      {/* Actions, or what replaces them: the close confirmation (see
          uiStore.requestCloseModal), what to do with the record of a day being
          unmarked, or another cell's session in place of Start. */}
      {closeConfirm ? (
        <CloseSessionConfirm
          elapsedLabel={formatTime(timer.elapsedSeconds)}
          isRunning={timer.isRunning}
          keepRef={keepSessionRef}
          onKeep={closeModal}
          onDiscard={discardSessionAndClose}
          onBack={cancelCloseConfirm}
        />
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
