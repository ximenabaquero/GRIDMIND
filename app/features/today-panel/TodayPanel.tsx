"use client";
import { useId, useMemo, useRef } from "react";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelTile } from "@/app/components/pixel/PixelTile";
import { parseDateKey } from "@/app/features/calendar/dateLabels";
import { DAY_ABBREVIATIONS } from "@/app/features/grid/gridLabels";
import { useTrackStore } from "@/app/store/trackStore";
import { MAX_ORDER_TASKS, MIN_ORDER_TASKS } from "./orderDay/orderPayload";
import { tasksToDo } from "./orderList";
import { DoneTasks } from "./DoneTasks";
import { MiniSuggestions } from "./MiniSuggestions";
import { OrderInfo } from "./OrderInfo";
import { moveTask, usePanelMemory, useTaskMoves } from "./panelActions";
import { PanelDialog } from "./PanelDialog";
import { cellOn, gridDayOf, panelSummary, selectOverdueTasks, selectTodayTasks, taskKey } from "./panelTasks";
import type { PanelTask } from "./panelTasks";
import { sectionTitleClass, smallButtonClass, titleNoteClass } from "./panelStyles";
import { QuickAdd } from "./QuickAdd";
import { buildSuggestions } from "./suggestions";
import { TaskRow } from "./TaskRow";
import { useOrderDay } from "./useOrderDay";
import { usePanelCells } from "./usePanelCells";

const TITLE = "Hoy y Pendientes";
const LOAD_ERROR = "No se pudieron cargar tus tareas de hoy ni tus pendientes.";

/** "sáb 19": today, for the title of its list (shown in capitals by the bitmap face). */
function todayLabel(todayKey: string): string {
  const [, , day] = parseDateKey(todayKey);
  return `${DAY_ABBREVIATIONS[gridDayOf(todayKey).dayIndex]} ${day}`;
}

interface TodayPanelProps {
  /** Per track id, as the page reads them (useStreaks); empty until known. */
  streaks: Readonly<Record<string, number>>;
  /** Whether to say that a task can be dragged to a day of its track: only while the grid,
   *  whose rows take it, is the view next to the panel. */
  dragTip?: boolean;
  /** What comes with the panel (the page's gym card): in its column from `lg` up, before
   *  the dialog box; below `lg`, after the grid's rows. */
  extra?: React.ReactNode;
}

/** Today's tasks first, and the ones left unchecked in the days before, to work on them
 *  without opening anything: check, edit, delete, add, take to another day. Under them, only
 *  while there are enough to order, the button that asks for an order to do them in
 *  ("Ordenar día con Claude"; what that sends away is told by the "i" next to it, OrderInfo),
 *  and one or two suggestions worked out here, which cost nothing (MiniSuggestions). At its
 *  foot, a dialog box that never asks for anything (PanelDialog).
 *
 *  From `lg` up it is a column to the right of the page: the page's container makes
 *  room for it under the header (see app/page.tsx, which looks for `data-side-panel`) and
 *  this places itself there, so it must stay inside that container without a positioned
 *  element in between. Below `lg` it is a block above the view, folded until it is opened:
 *  there the page's own column lays it out, which is how `extra` goes last, and unfolded it
 *  is the first of the page's tabs, shown without the view. */
export function TodayPanel({ streaks, extra, dragTip = true }: TodayPanelProps) {
  const tracks = useTrackStore((s) => s.tracks);
  const tracksStatus = useTrackStore((s) => s.status);
  const { cells, loading, failed, todayKey, retry } = usePanelCells();
  const moving = useTaskMoves((s) => s.moving);
  const rescheduling = useTaskMoves((s) => s.rescheduling);
  const open = usePanelMemory((s) => s.open);
  const bodyId = useId();
  const orderHintId = useId();
  const orderPrivacyId = useId();
  // Ordering and going back each replace the button that was pressed with the other one:
  // the focus goes to the one that comes, unless the user has taken it elsewhere meanwhile.
  const focusNext = useRef<"order" | "back" | null>(null);
  const takeFocus = (which: "order" | "back") => (target: HTMLElement | null) => {
    if (!target || focusNext.current !== which) return;
    focusNext.current = null;
    if (document.activeElement === document.body) target.focus();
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
  // Without tracks there is no panel: what comes with it goes under the grid, at any width.
  // Its box hides while it draws nothing, so it leaves no gap.
  if (tracks.length === 0 && !tracksPending) {
    return extra ? <div data-panel-extra className="order-last empty:hidden">{extra}</div> : null;
  }

  const moveTo = (task: PanelTask, toDate: string) => {
    if (cells) void moveTask(task, toDate, cellOn(cells, task.track.id, gridDayOf(toDate)));
  };
  const rowOf = (task: PanelTask, place?: { position: number; reason: string }) => (
    <TaskRow key={taskKey(task.cell.id, task.item.id)} task={task} todayKey={todayKey} onMove={moveTo} order={place} />
  );

  let content: React.ReactNode;
  if (failed) {
    content = (
      <div className="pixel-box pixel-box-danger flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
        <p className="min-w-[10rem] flex-1 text-xs leading-4 text-text-secondary">{LOAD_ERROR}</p>
        <PixelButton onClick={retry} disabled={loading} size="sm" className="mr-1 ml-auto disabled:cursor-wait">
          {loading ? "Reintentando…" : "Reintentar"}
        </PixelButton>
      </div>
    );
  } else if (!cells || tracks.length === 0) {
    content = (
      <div aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">Cargando tus tareas de hoy y tus pendientes</span>
        {/* As tall as the folded panel, so the grid doesn't jump when it arrives. */}
        <div aria-hidden="true" className="h-11 bg-dim animate-pulse lg:h-28" />
        <div aria-hidden="true" className="hidden h-40 bg-dim animate-pulse lg:block" />
      </div>
    );
  } else {
    const doneToday = today.filter((task) => task.item.done).length;
    const canOrder = toDo.length >= MIN_ORDER_TASKS;
    // Whether pressing the order button would send the tasks to Claude.
    const asksClaude = canOrder && !orderReady;
    content = (
      // One framed block on a phone; from `lg` up its parts are the boxes of the column.
      <div className="pixel-border-lavender lg:contents">
        {/* It covers the frame too (10px on each side): the whole block is the button. */}
        <button
          type="button"
          onClick={() => usePanelMemory.setState({ open: !open })}
          aria-expanded={open}
          aria-controls={bodyId}
          className="-m-2.5 flex min-h-11 w-[calc(100%+1.25rem)] items-center justify-between gap-2 px-4 text-left lg:hidden"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-x-2">
            <PixelIcon name="star" scale={1} className="text-accent" />
            <span className="font-pixel text-base leading-5 text-text-primary">{TITLE}</span>
            <span data-panel-summary className={titleNoteClass}>
              {panelSummary(toDo.length - overdue.length, overdue.length)}
            </span>
          </span>
          <PixelIcon name="arrowDown" className={`text-text-secondary ${open ? "-scale-y-100" : ""}`} />
        </button>

        {/* From `lg` up its parts are items of the column itself, next to `extra`. */}
        <div id={bodyId} className={`${open ? "flex" : "hidden"} flex-col gap-3 px-1 pt-3 pb-1 lg:contents`}>
          {ordered ? (
            <div data-panel-part="order" className="flex flex-col gap-2 lg:pixel-border-duo lg:p-1">
              <div className="flex flex-col items-start gap-1.5">
                <h2 className={sectionTitleClass}>Orden sugerido</h2>
                <button
                  type="button"
                  ref={takeFocus("back")}
                  onClick={() => {
                    focusNext.current = "order";
                    clear();
                  }}
                  className={smallButtonClass}
                >
                  Volver a la vista normal
                </button>
              </div>
              {ordered.reused && (
                <p data-order-reused className="text-[11px] leading-4 text-text-muted">
                  Orden guardado: no se volvió a consultar a Claude.
                </p>
              )}
              <ol className="flex flex-col gap-1">
                {ordered.ordered.map(({ task, reason }, i) => rowOf(task, { position: i + 1, reason }))}
              </ol>
              {ordered.rest.length > 0 && (
                <>
                  <h3 className="text-[11px] font-bold uppercase leading-4 text-text-muted">Sin ordenar</h3>
                  <ul data-order-rest className="flex flex-col gap-1">
                    {ordered.rest.map((task) => rowOf(task))}
                  </ul>
                </>
              )}
              {ordered.capped && (
                <p className="text-[11px] leading-4 text-text-muted">Se ordenaron las primeras {MAX_ORDER_TASKS}.</p>
              )}
            </div>
          ) : (
            <>
              <div data-panel-part="today" className="flex flex-col gap-2 lg:pixel-border lg:p-1">
                {/* Back from the ordered view with too few tasks left to order, there is no order
                    button to give the focus back to: the title of the lists takes it. */}
                <h2 ref={canOrder ? undefined : takeFocus("order")} tabIndex={-1} className="flex items-center gap-2">
                  <PixelTile name="star" />
                  <span className={sectionTitleClass}>
                    Hoy <span className="text-accent">({todayLabel(todayKey)})</span>
                  </span>
                  {today.length > 0 && (
                    <span className={`ml-auto tabular-nums ${titleNoteClass}`}>
                      {doneToday}/{today.length} hechas
                    </span>
                  )}
                </h2>
                <QuickAdd tracks={tracks} cells={cells} todayKey={todayKey} />
                {today.length === 0 ? (
                  <p className="text-xs leading-4 text-text-secondary">Aún no hay tareas para hoy.</p>
                ) : (
                  <>
                    {/* The ones still to do. The done ones wait under them, as green lines. */}
                    {doneToday < today.length ? (
                      <ul data-today-to-do className="flex flex-col gap-1">
                        {today.filter((task) => !task.item.done).map((task) => rowOf(task))}
                      </ul>
                    ) : (
                      <p className="text-xs leading-4 text-text-secondary">Hoy no queda nada por hacer.</p>
                    )}
                    {/* Gone with the last done task, so the next one starts folded again. */}
                    {doneToday > 0 && (
                      <DoneTasks count={doneToday}>
                        {today.filter((task) => task.item.done).map((task) => rowOf(task))}
                      </DoneTasks>
                    )}
                  </>
                )}
              </div>

              {overdue.length > 0 && (
                <div data-panel-part="overdue" className="pixel-box pixel-box-panel flex flex-col gap-2 p-2">
                  <div className="flex flex-col gap-1">
                    <h2 className="flex flex-wrap items-center gap-x-2">
                      <span className={sectionTitleClass}>Pendientes</span>
                      <span className={`uppercase ${titleNoteClass}`}>(días pasados)</span>
                      <span className="font-pixel ml-auto bg-danger px-1.5 text-base leading-5 text-black tabular-nums">
                        {overdue.length}
                      </span>
                    </h2>
                    {/* Dragging needs a mouse and the grid at its side. */}
                    {dragTip && (
                      <p className="hidden text-[11px] leading-4 text-text-muted lg:pointer-fine:block">
                        Arrastra una tarea a un día de su track, o usa Hoy y Mañana.
                      </p>
                    )}
                  </div>
                  <ul className="flex flex-col gap-1">{overdue.map((task) => rowOf(task))}</ul>
                </div>
              )}

              {/* Under the tasks it orders, and only while there are enough of them: with fewer
                  there is nothing to order. "[ ORDENAR DÍA con Claude ] (i)": the brackets
                  are a drawing. The note of the "i" opens under this row. */}
              {canOrder && (
                <div data-panel-part="order" className="flex flex-col gap-1.5">
                  <div className="relative flex items-center gap-1.5 pr-1 pb-1 sm:gap-2">
                    <button
                      type="button"
                      ref={takeFocus("order")}
                      // The only place that asks for an order: see useOrderDay.
                      onClick={() => {
                        focusNext.current = "back";
                        void order();
                      }}
                      // What it sends, when it sends something: the sentence of the "i".
                      aria-describedby={asksClaude ? orderPrivacyId : orderHintId}
                      disabled={ordering}
                      aria-busy={ordering}
                      className="pixel-btn pixel-btn-primary pixel-brackets pixel-btn-wrap min-w-0 flex-1 px-1 disabled:cursor-wait"
                    >
                      {ordering ? (
                        "Ordenando…"
                      ) : (
                        <>
                          Ordenar día <span className="font-sans text-sm normal-case">con Claude</span>
                        </>
                      )}
                    </button>
                    <OrderInfo textId={orderPrivacyId} current={asksClaude} />
                  </div>
                  {orderError && (
                    <p role="alert" className="pixel-box pixel-box-danger break-words px-2 py-1.5 text-xs leading-4 text-danger">
                      {orderError}
                    </p>
                  )}
                  {/* Only when the button won't ask Claude: then nothing is sent, and this says
                      what it does instead. `data-order-hint` is here or on the sentence of the "i". */}
                  {!asksClaude && (
                    <p id={orderHintId} data-order-hint="saved" className="text-[11px] leading-4 text-text-muted">
                      Ya tienes un orden de hoy guardado: verlo no vuelve a consultar a Claude.
                    </p>
                  )}
                </div>
              )}

              <MiniSuggestions
                suggestions={suggestions}
                cells={cells}
                todayKey={todayKey}
                rescheduling={rescheduling !== null}
              />
            </>
          )}

          {/* At the foot of the column from `lg` up: after `extra`, which comes later in the page. */}
          <div className="lg:order-last">
            <PanelDialog todayKey={todayKey} allDone={today.length > 0 && toDo.length === 0} />
          </div>
        </div>
      </div>
    );
  }

  return (
    // Below `lg` these three boxes draw nothing (`contents`): the panel and `extra` are items
    // of the page's column (app/page.tsx), the panel where it is and `extra` after the view.
    <aside
      data-side-panel
      aria-label={TITLE}
      className="contents lg:absolute lg:inset-y-0 lg:right-0 lg:block lg:w-[340px]"
    >
      {/* It follows the page down, so a task can be dragged to any row of a long grid. */}
      <div className="contents lg:sticky lg:top-6 lg:block lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
        <div className="contents lg:flex lg:flex-col lg:gap-3">
          {content}
          {/* Its box hides while it draws nothing, so it leaves no gap. */}
          {extra && (
            <div data-panel-extra className="order-last empty:hidden lg:order-none">
              {extra}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
