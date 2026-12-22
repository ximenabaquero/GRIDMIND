"use client";
import type { Track, Cell } from "@/app/lib/types";
import { getWeekDates } from "@/app/lib/types";
import { useGridStore } from "@/app/store/gridStore";
import { useActiveSessionStore, isSessionFor } from "@/app/store/activeSessionStore";
import { useTaskMoves } from "@/app/features/today-panel/panelActions";
import { GridCell, type CellDrop, type CellSessionState } from "./GridCell";

interface GridRowProps {
  track: Track;
  cells: (Cell | null)[];   // length 7, null = virtual empty cell
  todayIndex: number;       // 0-6 or -1 if not current week
  streak: number;
  /** The week is loading: `cells` is empty because it is unknown, so nothing is counted. */
  loading?: boolean;
  onCellClick: (dayIndex: number, cell: Cell | null) => void;
  /** The task dragged out of the side panel was dropped on that day of this row. */
  onTaskDrop?: (dayIndex: number) => void;
  onTrackClick: () => void;
  onDragHandlePointerDown: (e: React.PointerEvent) => void;
  isReordering?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

export function GridRow({
  track,
  cells,
  todayIndex,
  streak,
  loading = false,
  onCellClick,
  onTaskDrop,
  onTrackClick,
  onDragHandlePointerDown,
  isReordering,
  onMoveUp,
  onMoveDown,
}: GridRowProps) {
  const doneCount = cells.filter((c) => c?.status === "done").length;
  const doneText = `${loading ? "—" : doneCount}/${track.weeklyTarget}`;
  const pct = Math.round((doneCount / track.weeklyTarget) * 100);

  // The session started from ActivityModal and not saved yet, if it is on
  // this row (see activeSessionStore). Cells can be null (virtual), so the
  // match uses the displayed week.
  const weekId = useGridStore((s) => s.weekId);
  const dates = getWeekDates(weekId);
  const activeSession = useActiveSessionStore((s) => s.session);
  const sessionStateOf = (dayIndex: number): CellSessionState => {
    if (!isSessionFor(activeSession, { trackId: track.id, weekId, dayIndex })) return null;
    return activeSession.isPaused ? "paused" : "running";
  };

  // A task dragged out of the side panel (today-panel) can go to any day of its own
  // track: that row lights up, the others dim, and the day it is over stands out.
  const dragged = useTaskMoves((s) => s.dragged);
  const overDay = useTaskMoves((s) => (s.dragged?.track.id === track.id ? s.overDay : null));
  const { dragOver } = useTaskMoves.getState();
  const takesDrop = !!onTaskDrop && !loading && dragged?.track.id === track.id;
  const dropOn = (dayIndex: number): CellDrop | undefined => {
    // Not on the day it is already in.
    if (!takesDrop || dragged.cell.id === `${track.id}_${weekId}_${dayIndex}`) return undefined;
    return {
      over: overDay === dayIndex,
      onOver: () => dragOver(dayIndex),
      // Unless it is over another day already: the events of two cells may come in any order.
      onLeave: () => useTaskMoves.getState().overDay === dayIndex && dragOver(null),
      onDrop: () => onTaskDrop(dayIndex),
    };
  };

  return (
    <div
      data-drop-row={takesDrop ? "" : undefined}
      className={[
        "flex items-center gap-2 sm:gap-3 group rounded-lg transition-[opacity,box-shadow,background-color] duration-150",
        dragged && !takesDrop ? "opacity-40" : "",
      ].filter(Boolean).join(" ")}
      // A shadow, not a border: the row keeps its size.
      style={takesDrop ? { boxShadow: `0 0 0 4px ${track.color}14, 0 0 0 5px ${track.color}66`, backgroundColor: `${track.color}14` } : undefined}
    >
      {/* Drag handle — hidden on mobile */}
      <div
        onPointerDown={onDragHandlePointerDown}
        className="hidden sm:flex opacity-0 group-hover:opacity-40 hover:!opacity-100 cursor-grab active:cursor-grabbing shrink-0 items-center touch-none"
        title="Arrastra para reordenar"
      >
        <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" className="text-text-muted">
          <circle cx="2.5" cy="2.5"  r="1.5"/>
          <circle cx="7.5" cy="2.5"  r="1.5"/>
          <circle cx="2.5" cy="8"    r="1.5"/>
          <circle cx="7.5" cy="8"    r="1.5"/>
          <circle cx="2.5" cy="13.5" r="1.5"/>
          <circle cx="7.5" cy="13.5" r="1.5"/>
        </svg>
      </div>

      {/* Track label on mobile: compact, exactly as wide as WeekNav's spacer so the cells sit
          under their day. In reorder mode the icon and the ↑/↓ buttons go over it, not next to
          it: the label stays, invisible, and the row keeps its size. */}
      <div className="relative w-11 shrink-0 sm:hidden">
        <button
          onClick={onTrackClick}
          className={[
            "w-full flex flex-col items-center gap-0.5 rounded-md py-1 hover:bg-white/5 transition-colors",
            isReordering ? "invisible" : "",
          ].filter(Boolean).join(" ")}
        >
          <span className="text-xl leading-none">{track.icon}</span>
          <span className="sr-only">{track.name}</span>
          <p className="text-[11px] text-text-muted tabular-nums leading-tight">{doneText}</p>
          {streak >= 1 && (
            <p className="text-[11px] text-orange-400 leading-tight">🔥{streak}</p>
          )}
        </button>
        {isReordering && (
          <div className="absolute inset-0 flex items-center justify-between">
            <span aria-hidden="true" className="text-sm leading-none">{track.icon}</span>
            <div className="flex flex-col">
              <button
                onClick={onMoveUp}
                disabled={!onMoveUp}
                className="w-6 h-6 flex items-center justify-center rounded text-text-muted hover:text-text-primary hover:bg-white/5 transition-colors disabled:opacity-20"
                aria-label={`Subir ${track.name}`}
              >
                <svg viewBox="0 0 10 10" fill="none" className="w-3 h-3">
                  <path d="M2 7l3-4 3 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                onClick={onMoveDown}
                disabled={!onMoveDown}
                className="w-6 h-6 flex items-center justify-center rounded text-text-muted hover:text-text-primary hover:bg-white/5 transition-colors disabled:opacity-20"
                aria-label={`Bajar ${track.name}`}
              >
                <svg viewBox="0 0 10 10" fill="none" className="w-3 h-3">
                  <path d="M2 3l3 4 3-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Track label on desktop: a fixed width, the same as WeekNav's spacer, so a long name
          is cut (the whole one is in the tooltip) instead of pushing the cells off their day. */}
      <button
        onClick={onTrackClick}
        title={track.name}
        className="hidden sm:flex items-center gap-1.5 w-[130px] text-left shrink-0 rounded-md px-1.5 py-1 hover:bg-white/5 transition-colors"
      >
        <span className="shrink-0 text-base leading-none">{track.icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-text-primary truncate leading-tight">
            {track.name}
          </p>
          <p className="text-[11px] text-text-muted leading-tight flex items-center gap-1">
            {doneText}
            {streak >= 1 && (
              <span className="font-semibold text-orange-400">🔥{streak}</span>
            )}
          </p>
        </div>
      </button>

      {/* Cells */}
      <div className="flex-1 grid grid-cols-7 gap-1 sm:gap-1.5">
        {cells.map((cell, i) => {
          const virtualCell: Cell = cell ?? {
            id: `${track.id}_virtual_${i}`,
            trackId: track.id,
            weekId: "",
            dayIndex: i,
            status: "empty",
          };
          return (
            <GridCell
              key={i}
              track={track}
              cell={virtualCell}
              date={dates[i]}
              isToday={todayIndex === i}
              isBonus={i >= track.weeklyTarget}
              sessionState={sessionStateOf(i)}
              drop={dropOn(i)}
              onClick={() => onCellClick(i, cell)}
            />
          );
        })}
      </div>

      {/* Progress bar */}
      <div className="hidden sm:flex items-center w-12 shrink-0">
        <div className="w-full h-1 rounded-full bg-white/5 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${pct}%`,
              backgroundColor: track.color,
            }}
          />
        </div>
      </div>
    </div>
  );
}
