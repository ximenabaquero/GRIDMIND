"use client";
import { useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { Track, Cell } from "@/app/lib/types";
import { cellAriaLabel, formatMetric } from "./gridLabels";

/** State of an unsaved session started on this cell (null: none). */
export type CellSessionState = "running" | "paused" | null;

const SESSION_DOT_OUTLINE = "0 0 0 1px rgba(0, 0, 0, 0.6)";

interface GridCellProps {
  track: Track;
  cell: Cell;
  /** Day of the cell (UTC midnight, see getWeekDates): a virtual cell has no week of its own. */
  date: Date;
  isToday?: boolean;
  isBonus?: boolean;
  sessionState?: CellSessionState;
  onClick: () => void;
}

export function GridCell({ track, cell, date, isToday, isBonus, sessionState = null, onClick }: GridCellProps) {
  const isDone = cell.status === "done";
  const isGhost = cell.status === "ghost";
  const dimmed = isBonus && !isDone && !isGhost;

  const metric = formatMetric(track, cell);
  // The square shows it once the day is done.
  const metricTip = isDone ? metric : null;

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
    onClick();
  };

  return (
    <motion.button
      onClick={handleClick}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      disabled={isGhost}
      whileTap={!isGhost ? { scale: 0.88 } : undefined}
      className={[
        "relative w-full aspect-square rounded-md transition-all duration-150 outline-none",
        "focus-visible:ring-2 focus-visible:ring-white/30",
        isGhost
          ? "cursor-default"
          : "cursor-pointer hover:brightness-125 active:brightness-110",
        isToday && !isDone ? "ring-1 ring-white/20" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        backgroundColor: isDone
          ? track.color
          : `${track.color}${isGhost ? "0a" : "18"}`,
        // A past day left undone: faint diagonal stripes, dimmer than any cell that can be opened.
        backgroundImage: isGhost
          ? `repeating-linear-gradient(135deg, ${track.color}33 0 1.5px, transparent 1.5px 7px)`
          : undefined,
        border: isDone
          ? "none"
          : `1.5px ${dimmed ? "dashed" : "solid"} ${track.color}${isGhost ? "22" : "55"}`,
        boxShadow: isDone ? `0 0 12px ${track.color}55` : "none",
      }}
      aria-label={cellAriaLabel({ trackName: track.name, date, status: cell.status, metric, sessionState })}
      title={metricTip ?? undefined}
    >
      {/* Long-press metric tooltip (mobile) */}
      <AnimatePresence>
        {tipVisible && metricTip && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.9 }}
            transition={{ duration: 0.12 }}
            className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-50 pointer-events-none whitespace-nowrap"
          >
            <div
              className="text-[11px] font-semibold px-2 py-1 rounded-md shadow-xl border border-white/15"
              style={{ backgroundColor: track.color, color: "rgba(0,0,0,0.85)" }}
            >
              {metricTip}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isDone && (
          <motion.div
            key="fill"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 28 }}
            className="absolute inset-0 flex items-center justify-center"
          >
            {/* If metric available, show the value; else show check */}
            {cell.reflection?.metric ? (
              <span
                className="text-[11px] font-bold leading-none"
                style={{ color: "rgba(255,255,255,0.85)" }}
              >
                {cell.reflection.metric}
              </span>
            ) : (
              <motion.svg
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.25, delay: 0.05 }}
                viewBox="0 0 12 12"
                fill="none"
                className="w-3/5 h-3/5"
              >
                <motion.path
                  d="M2 6.5L5 9.5L10 3"
                  stroke="rgba(255,255,255,0.9)"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </motion.svg>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Item progress dots */}
      {!isDone && !isGhost && cell.items && cell.items.length > 0 && (
        <div className="absolute bottom-1 left-0 right-0 flex justify-center gap-1">
          {cell.items.slice(0, 5).map((item) => (
            <div
              key={item.id}
              className="w-1.5 h-1.5 rounded-full transition-all"
              style={{
                backgroundColor: item.done ? track.color : `${track.color}44`,
                boxShadow: item.done ? `0 0 4px ${track.color}88` : "none",
              }}
            />
          ))}
        </div>
      )}

      {/* Active session indicator, in the track's color: pulses while running,
          steady while paused. The thin dark outline keeps it visible on a done
          cell, which is filled with that same color. The aria-label says it too. */}
      {sessionState && (
        <span
          aria-hidden="true"
          data-session-indicator={sessionState}
          className="pointer-events-none absolute top-1 right-1 flex h-2 w-2"
        >
          {sessionState === "running" && (
            <span
              className="absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping"
              style={{ backgroundColor: track.color, boxShadow: SESSION_DOT_OUTLINE }}
            />
          )}
          <span
            data-session-dot
            className="relative inline-flex h-2 w-2 rounded-full"
            style={{ backgroundColor: track.color, boxShadow: SESSION_DOT_OUTLINE }}
          />
        </span>
      )}
    </motion.button>
  );
}
