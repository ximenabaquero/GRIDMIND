"use client";
import type { Track, Cell } from "@/app/lib/types";
import { getWeekDates } from "@/app/lib/types";
import { useGridStore } from "@/app/store/gridStore";
import { useActiveSessionStore, isSessionFor } from "@/app/store/activeSessionStore";
import { useTaskMoves } from "@/app/features/today-panel/panelActions";
import { PixelGlyph, PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelMeter } from "@/app/components/pixel/PixelMeter";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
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
      className={`group flex items-center gap-2 sm:gap-3 ${dragged && !takesDrop ? "opacity-40" : ""}`}
      // A shadow, not a border: the row keeps its size.
      style={takesDrop ? { boxShadow: `0 0 0 2px #000000, 0 0 0 4px ${track.color}` } : undefined}
    >
      {/* Drag handle — hidden on mobile */}
      <div
        onPointerDown={onDragHandlePointerDown}
        className="hidden w-[10px] shrink-0 cursor-grab touch-none items-center justify-center text-text-muted opacity-0 hover:text-text-primary group-hover:opacity-100 active:cursor-grabbing sm:flex"
        title="Arrastra para reordenar"
      >
        <PixelIcon name="grip" />
      </div>

      {/* Track label on mobile: compact, exactly as wide as WeekNav's spacer so the cells sit
          under their day. In reorder mode the icon and the ↑/↓ buttons go over it, not next to
          it: the label stays, invisible, and the row keeps its size. */}
      <div className="relative w-12 shrink-0 sm:hidden">
        <button
          onClick={onTrackClick}
          className={`flex min-h-12 w-full flex-col items-center justify-center gap-0.5 hover:bg-dim ${
            isReordering ? "invisible" : ""
          }`}
        >
          <span className="flex items-center gap-0.5">
            <TrackIcon track={track} />
            <span className="sr-only">{track.name}</span>
          </span>
          <span className="flex items-center gap-0.5 text-[11px] leading-3 text-text-muted tabular-nums">
            {doneText}
            {streak >= 1 && (
              <span className="flex items-center gap-px text-accent">
                <PixelGlyph char="🔥" icon="flame" />
                {streak}
              </span>
            )}
          </span>
        </button>
        {isReordering && (
          <div className="absolute inset-0 flex items-center justify-between">
            <TrackIcon track={track} size={16} />
            <div className="flex flex-col">
              <button
                onClick={onMoveUp}
                disabled={!onMoveUp}
                className="flex h-6 w-7 items-center justify-center text-text-secondary hover:bg-dim hover:text-text-primary disabled:text-border"
                aria-label={`Subir ${track.name}`}
                title="Subir"
              >
                <PixelIcon name="arrowDown" className="-scale-y-100" />
              </button>
              <button
                onClick={onMoveDown}
                disabled={!onMoveDown}
                className="flex h-6 w-7 items-center justify-center text-text-secondary hover:bg-dim hover:text-text-primary disabled:text-border"
                aria-label={`Bajar ${track.name}`}
                title="Bajar"
              >
                <PixelIcon name="arrowDown" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Track label on desktop: it takes the room the cells leave, the same as WeekNav's
          spacer, so a long name is cut (the whole one is in the tooltip) instead of pushing
          the cells off their day. The count and the streak go right after the name: the room
          a short name leaves stays at the end of the label, not between a track and its numbers. */}
      <button
        onClick={onTrackClick}
        title={track.name}
        className="hidden min-h-10 min-w-0 flex-1 items-center gap-2 px-1 text-left hover:bg-dim sm:flex"
      >
        <TrackIcon track={track} />
        <span className="min-w-0 truncate text-sm leading-5 text-text-primary">{track.name}</span>
        <span className="font-pixel shrink-0 text-base leading-5 text-text-secondary tabular-nums">{doneText}</span>
        {streak >= 1 && (
          <span className="font-pixel flex shrink-0 items-center gap-1 text-base leading-5 text-accent">
            <PixelGlyph char="🔥" icon="flame" />
            {streak}
          </span>
        )}
      </button>

      {/* Cells: as wide as their column on a phone, 40px each from `sm` up. */}
      <div className="grid flex-1 grid-cols-7 sm:w-[328px] sm:flex-none sm:gap-2">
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

      {/* The week's goal: one block per day it asks for. */}
      <div className="hidden w-12 shrink-0 items-center sm:flex">
        <PixelMeter value={doneCount} max={track.weeklyTarget} tone="accent" cap={48} />
      </div>
    </div>
  );
}
