"use client";
import { useState } from "react";
import { MONTH_LOAD_ERROR, useCalendarCells } from "./useCalendarCells";
import { DayModal } from "./DayModal";
import { getTodayLocal } from "@/app/lib/today";
import { DAY_ABBR, formatMonth } from "./dateLabels";
import { daySummaryLabel, getTrackDots } from "./daySummary";
import type { DayTask } from "./useCalendarCells";

/** Track dots a day shows on mobile: two rows of four, which fit at 360 px. With
 *  more tracks, the last two dots leave their place to a "+N". */
const MAX_TRACK_DOTS = 8;

interface CalendarDay {
  dateKey: string;
  dayOfMonth: number;
  isCurrentMonth: boolean;
  isToday: boolean;
}

function buildCalendarGrid(year: number, month: number): CalendarDay[] {
  const firstOfMonth = new Date(Date.UTC(year, month, 1));
  const lastOfMonth = new Date(Date.UTC(year, month + 1, 0));

  // Find Monday of the week containing the 1st
  const startDow = firstOfMonth.getUTCDay(); // 0=Sun…6=Sat
  const startOffset = startDow === 0 ? -6 : 1 - startDow;
  const gridStart = new Date(Date.UTC(year, month, 1 + startOffset));

  // Find Sunday of the week containing the last day
  const endDow = lastOfMonth.getUTCDay();
  const endOffset = endDow === 0 ? 0 : 7 - endDow;
  const gridEnd = new Date(lastOfMonth);
  gridEnd.setUTCDate(lastOfMonth.getUTCDate() + endOffset);

  // dateKeys are plain calendar dates (UTC-midnight Dates are only a
  // timezone-free container), so "today" must be the user's local date
  const todayKey = getTodayLocal().dateKey;

  const days: CalendarDay[] = [];
  const cur = new Date(gridStart);
  while (cur <= gridEnd) {
    const y = cur.getUTCFullYear(), m = cur.getUTCMonth(), d = cur.getUTCDate();
    const dateKey = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    days.push({
      dateKey,
      dayOfMonth: d,
      isCurrentMonth: m === month,
      isToday: dateKey === todayKey,
    });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return days;
}

/** Shown instead of the days when the month failed to load: their tasks are unknown, and
 *  empty days would look like a month with nothing done. Stays up (button busy) while a
 *  retry is in flight. Same look as the grid's WeekLoadError. */
function MonthLoadError({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 bg-bg-surface border border-red-500/20 rounded-xl p-4">
      <span
        aria-hidden="true"
        className="flex w-9 h-9 shrink-0 items-center justify-center rounded-full bg-red-500/10 text-red-400"
      >
        <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4">
          <path d="M8 4.5v4M8 11.25v.25" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
      <p className="flex-1 min-w-[12rem] text-sm text-text-secondary leading-snug">{MONTH_LOAD_ERROR}</p>
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className="ml-auto px-4 py-2 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 border border-violet-500/30 hover:border-violet-500/50 text-sm font-medium transition-colors disabled:opacity-60 disabled:cursor-wait"
      >
        {retrying ? "Reintentando…" : "Reintentar"}
      </button>
    </div>
  );
}

export function CalendarMonth() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth()); // 0-indexed
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  const { dayTaskMap, dayStatusMap, loading, failed, ready, retry } = useCalendarCells(year, month);
  const days = buildCalendarGrid(year, month);

  const prevMonth = () => {
    if (month === 0) { setYear((y) => y - 1); setMonth(11); }
    else setMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (month === 11) { setYear((y) => y + 1); setMonth(0); }
    else setMonth((m) => m + 1);
  };

  return (
    <div className="flex flex-col gap-3">

      {/* Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-text-primary">
          {formatMonth(year, month)}
          {loading && (
            <span className="ml-2 text-xs font-normal text-text-muted">…</span>
          )}
        </h2>
        <div className="flex items-center gap-1">
          <button
            onClick={prevMonth}
            className="p-1.5 rounded-md hover:bg-white/8 text-text-secondary hover:text-text-primary transition-colors"
            aria-label="Mes anterior"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4">
              <path d="M10 12L6 8l4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            onClick={nextMonth}
            className="p-1.5 rounded-md hover:bg-white/8 text-text-secondary hover:text-text-primary transition-colors"
            aria-label="Mes siguiente"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4">
              <path d="M6 12l4-4-4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* Day-of-week headers */}
      <div className="grid grid-cols-7 gap-px">
        {DAY_ABBR.map((label) => (
          <div
            key={label}
            className="text-center text-[11px] font-semibold tracking-wide text-text-muted py-1"
          >
            {label}
          </div>
        ))}
      </div>

      {/* Calendar grid. No day opens until the month's tasks are known: DayModal would show
          it empty, and a task added there would replace the stored ones. */}
      {failed ? (
        <MonthLoadError retrying={loading} onRetry={retry} />
      ) : (
        <div
          inert={!ready}
          aria-busy={loading}
          className={`grid grid-cols-7 gap-px transition-opacity ${ready ? "" : "opacity-50 delay-200"}`}
        >
          {days.map((day) => {
            const tasks: DayTask[] = dayTaskMap[day.dateKey] ?? [];
            const visibleTasks = tasks.slice(0, 3);
            const overflow = tasks.length - visibleTasks.length;
            const statuses = dayStatusMap[day.dateKey] ?? [];
            const doneStatuses = statuses.slice(0, 7);
            const trackDots = getTrackDots(tasks, statuses);
            const visibleDots =
              trackDots.length > MAX_TRACK_DOTS ? trackDots.slice(0, MAX_TRACK_DOTS - 2) : trackDots;
            const hiddenDots = trackDots.length - visibleDots.length;

            return (
              <button
                key={day.dateKey}
                onClick={() => { if (ready) setSelectedDateKey(day.dateKey); }}
                aria-label={daySummaryLabel(day.dateKey, trackDots)}
                aria-current={day.isToday ? "date" : undefined}
                className={[
                  "relative flex flex-col gap-0.5 p-1 sm:p-1.5 rounded-md text-left transition-colors min-h-[56px]",
                  "hover:bg-white/5",
                  day.isToday
                    ? "ring-1 ring-violet-500/40 bg-violet-500/5"
                    : "bg-white/2",
                  !day.isCurrentMonth ? "opacity-30" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span
                  className={[
                    "text-xs font-semibold leading-none",
                    day.isToday ? "text-violet-300" : "text-text-secondary",
                  ].join(" ")}
                >
                  {day.dayOfMonth}
                </span>

                {/* Mobile: only the tracks' dots, filled when done. Tapping the day
                    opens DayModal with the detail. */}
                {trackDots.length > 0 && (
                  <div className="flex sm:hidden flex-wrap items-center gap-0.5 mt-1">
                    {visibleDots.map(({ track, done }) => (
                      <span
                        key={track.id}
                        className="w-2 h-2 rounded-full border-[1.5px]"
                        style={{ borderColor: track.color, backgroundColor: done ? track.color : "transparent" }}
                      />
                    ))}
                    {hiddenDots > 0 && (
                      <span className="text-[11px] leading-none text-text-muted">+{hiddenDots}</span>
                    )}
                  </div>
                )}

                {/* sm+: the first tasks of the day */}
                <div className="hidden sm:flex flex-col gap-px mt-0.5">
                  {visibleTasks.map((dt) => (
                    <div
                      key={dt.task.id}
                      className="flex items-center gap-0.5 overflow-hidden"
                    >
                      <div
                        className="shrink-0 w-1 h-1 rounded-full"
                        style={{ backgroundColor: dt.track.color }}
                      />
                      <span
                        className="text-[11px] leading-tight truncate"
                        style={{
                          color: dt.task.done
                            ? "rgba(255,255,255,0.3)"
                            : "rgba(255,255,255,0.7)",
                          textDecoration: dt.task.done ? "line-through" : "none",
                        }}
                      >
                        {dt.task.text}
                      </span>
                    </div>
                  ))}
                  {overflow > 0 && (
                    <span className="text-[11px] text-text-muted leading-tight">
                      +{overflow} más
                    </span>
                  )}
                </div>

                {/* sm+: done-habit dots */}
                {doneStatuses.length > 0 && (
                  <div className="hidden sm:flex flex-wrap gap-px mt-auto pt-0.5">
                    {doneStatuses.map((s) => (
                      <div
                        key={s.track.id}
                        className="w-1.5 h-1.5 rounded-sm"
                        style={{ backgroundColor: s.track.color }}
                        title={s.track.name}
                      />
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Day detail modal — remounts per dateKey to reset local state */}
      {selectedDateKey && (
        <DayModal
          key={selectedDateKey}
          dateKey={selectedDateKey}
          dayTasks={dayTaskMap[selectedDateKey] ?? []}
          dayStatuses={dayStatusMap[selectedDateKey] ?? []}
          onClose={() => setSelectedDateKey(null)}
        />
      )}
    </div>
  );
}
