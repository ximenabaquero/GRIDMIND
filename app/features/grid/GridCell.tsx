"use client";
import { useState, useRef } from "react";
import type { CSSProperties } from "react";
import type { Track, Cell } from "@/app/lib/types";
import { cellAriaLabel, formatMetric } from "./gridLabels";

/** State of an unsaved session started on this cell (null: none). */
export type CellSessionState = "running" | "paused" | null;

/** A cell that takes what is being dragged over the grid (a task of the side panel). */
export interface CellDrop {
  /** It is over this cell now. */
  over: boolean;
  onOver: () => void;
  onLeave: () => void;
  onDrop: () => void;
}

interface GridCellProps {
  track: Track;
  cell: Cell;
  /** Day of the cell (UTC midnight, see getWeekDates): a virtual cell has no week of its own. */
  date: Date;
  isToday?: boolean;
  isBonus?: boolean;
  sessionState?: CellSessionState;
  /** Set while something that can be dropped here is being dragged. */
  drop?: CellDrop;
  onClick: () => void;
}

/** The number a done gem shows instead of its check, if it fits the stone: up to 5
 *  characters, smaller the longer it is. The whole value is in the tooltip and the label. */
function gemNumber(cell: Cell): { text: string; size: string } | null {
  const metric = cell.reflection?.metric;
  if (!metric) return null;
  const text = String(metric);
  if (text.length > 5) return null;
  return { text, size: text.length <= 3 ? "text-xs" : text.length === 4 ? "text-[11px]" : "text-[9px]" };
}

/** A day of a track: a gem of 36 to 40px in a button that is 40px tall and as wide as its
 *  column, so it is easy to tap. The stone is the track's color. */
export function GridCell({ track, cell, date, isToday, isBonus, sessionState = null, drop, onClick }: GridCellProps) {
  const isDone = cell.status === "done";
  const isGhost = cell.status === "ghost";

  const metric = formatMetric(track, cell);
  // The square shows it once the day is done.
  const metricTip = isDone ? metric : null;
  const number = isDone ? gemNumber(cell) : null;

  const [tipVisible, setTipVisible] = useState(false);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didLongPress = useRef(false);

  const cancelLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleTouchStart = () => {
    if (!metricTip) return;
    didLongPress.current = false;
    longPressTimer.current = setTimeout(() => {
      didLongPress.current = true;
      setTipVisible(true);
      setTimeout(() => setTipVisible(false), 1800);
    }, 450);
  };

  const handleTouchEnd = () => cancelLongPress();
  const handleTouchMove = () => cancelLongPress();

  const handleClick = () => {
    if (didLongPress.current) {
      didLongPress.current = false;
      return;
    }
    // Only for the moment a task is dragged over it, when it isn't `disabled` (see below).
    if (isGhost) return;
    onClick();
  };

  // The look of the gem. A day outside the week's goal is dotted while it is empty.
  const look = isDone
    ? "pixel-gem-done pixel-collect"
    : isGhost
      ? "pixel-gem-ghost"
      : cell.status === "in-progress"
        ? "pixel-gem-progress"
        : isBonus
          ? "pixel-gem-empty"
          : "pixel-gem-open";
  const gemStyle = {
    "--gem": track.color,
    // Today's day, until it is done: a white frame, like a menu's cursor.
    ...(isToday && !isDone && !isGhost ? { "--gem-frame": "#FFFFFF" } : null),
    ...(number ? { "--gem-mark": "none" } : null),
  } as CSSProperties;

  return (
    <button
      onClick={handleClick}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      onDragOver={
        drop &&
        ((e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          if (!drop.over) drop.onOver();
        })
      }
      onDragLeave={
        drop &&
        ((e) => {
          // Not when it only moved over something inside the cell.
          if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) drop.onLeave();
        })
      }
      onDrop={
        drop &&
        ((e) => {
          e.preventDefault();
          drop.onDrop();
        })
      }
      data-drop-target={drop ? (drop.over ? "over" : "ready") : undefined}
      // A day left undone can't be opened, but it takes a task: it isn't disabled meanwhile,
      // as a disabled button gets no drag events.
      disabled={isGhost && !drop}
      aria-disabled={isGhost && !!drop ? true : undefined}
      className={`group/cell relative flex h-10 w-full items-center justify-center ${
        isGhost ? "cursor-default" : "cursor-pointer"
      } ${drop?.over ? "z-10" : ""}`}
      aria-label={cellAriaLabel({ trackName: track.name, date, status: cell.status, metric, sessionState })}
      title={metricTip ?? undefined}
    >
      <span
        // A new element when the day is done, so the "collect" frame plays then.
        key={isDone ? "done" : "open"}
        data-gem={cell.status}
        className={[
          "relative flex size-9 items-center justify-center min-[390px]:size-10",
          look,
          isGhost ? "" : "group-hover/cell:brightness-125 group-active/cell:translate-y-0.5",
          drop?.over ? "outline-2 outline-offset-2 outline-white" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        style={gemStyle}
      >
        {number && (
          <span className={`font-bold leading-none text-black ${number.size}`}>{number.text}</span>
        )}

        {/* The tasks of the day, one square each: lit when it is checked. */}
        {!isDone && !isGhost && cell.items && cell.items.length > 0 && (
          <span className="absolute inset-x-0 bottom-1 flex justify-center gap-0.5">
            {cell.items.slice(0, 5).map((item) => (
              <span
                key={item.id}
                data-pip={item.done ? "done" : "todo"}
                className={`size-1 ${item.done ? "" : "bg-border"}`}
                style={item.done ? { backgroundColor: track.color } : undefined}
              />
            ))}
          </span>
        )}

        {/* Active session indicator, in the track's color: blinks while running, steady
            while paused. The black outline keeps it visible on a done gem, which is filled
            with that same color. The aria-label says it too. */}
        {sessionState && (
          <span
            aria-hidden="true"
            data-session-indicator={sessionState}
            className="pointer-events-none absolute -top-0.5 -right-0.5 flex size-2 bg-black shadow-[0_0_0_2px_#000000]"
          >
            <span
              data-session-dot
              className={`size-full ${sessionState === "running" ? "pixel-blink" : ""}`}
              style={{ backgroundColor: track.color }}
            />
          </span>
        )}
      </span>

      {/* Long-press metric tooltip (mobile) */}
      {tipVisible && metricTip && (
        <span className="pixel-box pixel-box-white pointer-events-none absolute bottom-full left-1/2 z-50 mb-1 -translate-x-1/2 whitespace-nowrap px-2 py-1 text-[11px] font-bold leading-4 text-text-primary">
          {metricTip}
        </span>
      )}
    </button>
  );
}
