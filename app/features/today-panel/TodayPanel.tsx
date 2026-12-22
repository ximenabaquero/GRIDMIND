"use client";
import { useId, useMemo, useRef } from "react";
import { useTrackStore } from "@/app/store/trackStore";
import { MAX_ORDER_TASKS, MIN_ORDER_TASKS } from "./orderDay/orderPayload";
import { tasksToDo } from "./orderList";
import { MiniSuggestions } from "./MiniSuggestions";
import { moveTask, usePanelMemory, useTaskMoves } from "./panelActions";
import { cellOn, gridDayOf, panelSummary, selectOverdueTasks, selectTodayTasks, taskKey } from "./panelTasks";
import type { PanelTask } from "./panelTasks";
import { desktopCardClass, focusRing, primaryButtonClass, sectionTitleClass } from "./panelStyles";
import { QuickAdd } from "./QuickAdd";
import { buildSuggestions } from "./suggestions";
import { TaskRow } from "./TaskRow";
import { useOrderDay } from "./useOrderDay";
import { usePanelCells } from "./usePanelCells";

const TITLE = "Hoy y Pendientes";
const LOAD_ERROR = "No se pudieron cargar tus tareas de hoy ni tus pendientes.";

/** Today's tasks and the ones left unchecked in the days before, to work on them without
 *  opening anything: check, edit, delete, add, take to another day. Between them, one or
 *  two suggestions worked out here, which cost nothing (MiniSuggestions). And, only when
 *  asked for with its button, an order to do them in ("Ordéname el día").
 *
 *  `streaks`: per track id, as the grid computes them (useStreaks); empty until known.
 *
 *  From `lg` up it is a column to the right of the page: the page's container makes
 *  room for it (see app/page.tsx, which looks for `data-side-panel`) and this places
 *  itself there, so it must stay inside that container without a positioned element in
 *  between. Below `lg` it is a card above the grid, folded until it is opened. */
export function TodayPanel({ streaks }: { streaks: Readonly<Record<string, number>> }) {
  const tracks = useTrackStore((s) => s.tracks);
  const tracksStatus = useTrackStore((s) => s.status);
  const { cells, loading, failed, todayKey, retry } = usePanelCells();
  const moving = useTaskMoves((s) => s.moving);
  const rescheduling = useTaskMoves((s) => s.rescheduling);
  const open = usePanelMemory((s) => s.open);
  const bodyId = useId();
  const orderHintId = useId();
  // Ordering and going back each replace the button that was pressed with the other one:
  // the focus goes to the one that comes, unless the user has taken it elsewhere meanwhile.
  const focusNext = useRef<"order" | "back" | null>(null);
  const takeFocus = (which: "order" | "back") => (button: HTMLButtonElement | null) => {
    if (!button || focusNext.current !== which) return;
    focusNext.current = null;
    if (document.activeElement === document.body) button.focus();
  };

  const today = useMemo(
    () => (cells ? selectTodayTasks(Object.values(cells), tracks, todayKey, moving) : []),
    [cells, tracks, todayKey, moving]
  );
  const overdue = useMemo(
    () => (cells ? selectOverdueTasks(Object.values(cells), tracks, todayKey, moving) : []),
    [cells, tracks, todayKey, moving]
  );
  const toDo = useMemo(() => tasksToDo(today, overdue), [today, overdue]);
  const suggestions = useMemo(
    () => (cells ? buildSuggestions({ overdue, tracks, cells, todayKey, streaks, rescheduling }) : []),
    [overdue, tracks, cells, todayKey, streaks, rescheduling]
  );
  // Until the tasks are known there is nothing to lay an order over.
  const { shown: ordered, ordering, error: orderError, ready: orderReady, order, clear } = useOrderDay(
    todayKey,
    cells && tracks.length > 0 ? toDo : null
  );

  const tracksPending = tracksStatus === "idle" || tracksStatus === "loading";
  if (tracks.length === 0 && !tracksPending) return null;

  const moveTo = (task: PanelTask, toDate: string) => {
    if (cells) void moveTask(task, toDate, cellOn(cells, task.track.id, gridDayOf(toDate)));
  };
  const rowOf = (task: PanelTask, place?: { position: number; reason: string }) => (
    <TaskRow key={taskKey(task.cell.id, task.item.id)} task={task} todayKey={todayKey} onMove={moveTo} order={place} />
  );

  let content: React.ReactNode;
  if (failed) {
    content = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-red-500/20 bg-bg-surface p-3">
        <p className="min-w-[10rem] flex-1 text-xs leading-snug text-text-secondary">{LOAD_ERROR}</p>
        <button
          type="button"
          onClick={retry}
          disabled={loading}
          className={`ml-auto h-8 px-3 pointer-coarse:h-10 disabled:cursor-wait ${primaryButtonClass}`}
        >
          {loading ? "Reintentando…" : "Reintentar"}
        </button>
      </div>
    );
  } else if (!cells || tracks.length === 0) {
    content = (
      <div aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">Cargando tus tareas de hoy y tus pendientes</span>
        {/* As tall as the folded panel, so the grid doesn't jump when it arrives. */}
        <div aria-hidden="true" className="h-11 rounded-xl bg-white/3 animate-pulse lg:h-28" />
        <div aria-hidden="true" className="hidden h-40 rounded-xl bg-white/3 animate-pulse lg:block" />
      </div>
    );
  } else {
    const doneToday = today.filter((task) => task.item.done).length;
    const canOrder = toDo.length >= MIN_ORDER_TASKS;
    content = (
      // One card on a phone; from `lg` up its parts are the cards of the column.
      <div className="rounded-xl border border-border bg-bg-surface lg:contents">
        <button
          type="button"
          onClick={() => usePanelMemory.setState({ open: !open })}
          aria-expanded={open}
          aria-controls={bodyId}
          className={`lg:hidden flex w-full min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-left ${focusRing}`}
        >
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="text-xs font-semibold text-text-primary">{TITLE}</span>
            <span data-panel-summary className="text-[11px] text-text-muted">
              {panelSummary(toDo.length - overdue.length, overdue.length)}
            </span>
          </span>
          <svg
            viewBox="0 0 10 10"
            fill="none"
            aria-hidden="true"
            className={`h-3 w-3 shrink-0 text-text-muted transition-transform ${open ? "rotate-180" : ""}`}
          >
            <path d="M2 3.5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <div
          id={bodyId}
          className={`${open ? "flex" : "hidden"} lg:flex flex-col gap-3 border-t border-border p-3 lg:border-0 lg:p-0`}
        >
          {ordered ? (
            <div data-panel-part="order" className={`flex flex-col gap-2.5 ${desktopCardClass}`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className={sectionTitleClass}>Orden sugerido</h2>
                <button
                  type="button"
                  ref={takeFocus("back")}
                  onClick={() => {
                    focusNext.current = "order";
                    clear();
                  }}
                  className={`h-7 px-2.5 text-[11px] pointer-coarse:h-10 ${primaryButtonClass}`}
                >
                  Volver a la vista normal
                </button>
              </div>
              {ordered.reused && (
                <p data-order-reused className="text-[11px] leading-snug text-text-muted">
                  Orden guardado: no se volvió a consultar a Claude.
                </p>
              )}
              {ordered.tip && (
                <p data-order-tip className="rounded-lg bg-violet-500/10 px-2.5 py-2 text-xs leading-snug text-violet-200">
                  {ordered.tip}
                </p>
              )}
              <ol className="flex flex-col gap-1">
                {ordered.ordered.map(({ task, reason }, i) => rowOf(task, { position: i + 1, reason }))}
              </ol>
              {ordered.rest.length > 0 && (
                <>
                  <h3 className="text-[11px] font-semibold text-text-muted">Sin ordenar</h3>
                  <ul data-order-rest className="flex flex-col gap-1">
                    {ordered.rest.map((task) => rowOf(task))}
                  </ul>
                </>
              )}
              {ordered.capped && (
                <p className="text-[11px] leading-snug text-text-muted">Se ordenaron las primeras {MAX_ORDER_TASKS}.</p>
              )}
            </div>
          ) : (
            <>
              <div data-panel-part="order" className={`flex flex-col gap-1.5 ${desktopCardClass}`}>
                <button
                  type="button"
                  ref={takeFocus("order")}
                  // The only place that asks for an order: see useOrderDay.
                  onClick={() => {
                    if (!canOrder) return;
                    focusNext.current = "back";
                    void order();
                  }}
                  // Without enough tasks it can still take the focus, and says why (the line
                  // below): a `disabled` button would be skipped by the keyboard.
                  aria-disabled={!canOrder || undefined}
                  aria-describedby={orderHintId}
                  disabled={ordering}
                  aria-busy={ordering}
                  className={`h-9 w-full px-3 pointer-coarse:h-10 disabled:cursor-wait aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:border-violet-500/30 aria-disabled:hover:bg-violet-500/20 ${primaryButtonClass}`}
                >
                  {ordering ? "Ordenando…" : "Ordéname el día"}
                </button>
                {orderError && (
                  <p
                    role="alert"
                    className="break-words rounded-md border border-red-500/20 bg-red-500/10 px-2 py-1.5 text-xs leading-snug text-red-200"
                  >
                    {orderError}
                  </p>
                )}
                <p
                  id={orderHintId}
                  data-order-hint={canOrder && orderReady ? "saved" : "ask"}
                  className="text-[11px] leading-snug text-text-muted"
                >
                  {!canOrder
                    ? `Con al menos ${MIN_ORDER_TASKS} tareas sin marcar, Claude te sugiere en qué orden hacerlas.`
                    : orderReady
                      ? "Ya tienes un orden de hoy guardado: verlo no vuelve a consultar a Claude."
                      : "Envía a Claude (Anthropic) el texto de tus tareas sin marcar y el nombre de su track."}
                </p>
              </div>

              <MiniSuggestions
                suggestions={suggestions}
                cells={cells}
                todayKey={todayKey}
                rescheduling={rescheduling !== null}
              />

              <div data-panel-part="today" className={`flex flex-col gap-2 ${desktopCardClass}`}>
                <h2 className={`flex items-center justify-between gap-2 ${sectionTitleClass}`}>
                  Hoy
                  {today.length > 0 && (
                    <span className="text-[11px] font-normal normal-case tracking-normal tabular-nums">
                      {doneToday}/{today.length} hechas
                    </span>
                  )}
                </h2>
                <QuickAdd tracks={tracks} cells={cells} todayKey={todayKey} />
                {today.length === 0 ? (
                  <p className="text-xs leading-snug text-text-secondary">Aún no hay tareas para hoy.</p>
                ) : (
                  <ul className="flex flex-col gap-1">{today.map((task) => rowOf(task))}</ul>
                )}
              </div>

              {overdue.length > 0 && (
                <div data-panel-part="overdue" className={`flex flex-col gap-2 ${desktopCardClass}`}>
                  <div className="flex flex-col gap-1">
                    <h2 className={`flex items-center justify-between gap-2 ${sectionTitleClass}`}>
                      Pendientes
                      <span className="rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[11px] leading-none tracking-normal text-amber-300 tabular-nums">
                        {overdue.length}
                      </span>
                    </h2>
                    {/* Dragging needs a mouse and the grid at its side. */}
                    <p className="hidden text-[11px] leading-snug text-text-muted lg:pointer-fine:block">
                      Arrastra una tarea a un día de su track, o usa Hoy y Mañana.
                    </p>
                  </div>
                  <ul className="flex flex-col gap-1">{overdue.map((task) => rowOf(task))}</ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <aside data-side-panel aria-label={TITLE} className="lg:absolute lg:top-6 lg:bottom-6 lg:right-4 lg:w-[340px]">
      {/* It follows the page down, so a task can be dragged to any row of a long grid. */}
      <div className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
        <div className="flex flex-col gap-3">{content}</div>
      </div>
    </aside>
  );
}
