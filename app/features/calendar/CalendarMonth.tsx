"use client";
import { useState } from "react";
import { MONTH_LOAD_ERROR, useCalendarCells } from "./useCalendarCells";
import { DayModal } from "./DayModal";
import { getTodayLocal } from "@/app/lib/today";
import { DAY_ABBR, formatMonth } from "./dateLabels";
import { daySummaryLabel, getTrackDots } from "./daySummary";
import type { DayTask } from "./useCalendarCells";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelTile } from "@/app/components/pixel/PixelTile";

/** Track dots a day shows on mobile: two rows of four, which fit at 360 px. With
 *  more tracks, the last two dots leave their place to a "+N". */
const MAX_TRACK_DOTS = 8;

/** Tasks a day lists from `sm` up: the ones still to do, each in up to two lines. */
const MAX_DAY_TASKS = 3;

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
    <div className="pixel-box pixel-box-danger flex flex-wrap items-center gap-3 p-4">
      <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center bg-danger text-black">
        <PixelIcon name="bang" />
      </span>
      <p className="flex-1 min-w-[12rem] text-sm leading-5 text-text-secondary">{MONTH_LOAD_ERROR}</p>
      <PixelButton onClick={onRetry} disabled={retrying} className="ml-auto disabled:cursor-wait">
        {retrying ? "Reintentando…" : "Reintentar"}
      </PixelButton>
    </div>
  );
}

interface CalendarMonthProps {
  /** What opens the header row, at its left (the page's view toggle). */
  viewSwitch?: React.ReactNode;
}

export function CalendarMonth({ viewSwitch }: CalendarMonthProps) {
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

      {/* Header: the view toggle at the left; the month and its arrows at the right, and on
          a line of their own on a phone. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {viewSwitch}
        <div className="flex items-center justify-between gap-3 max-sm:w-full sm:ml-auto">
        <h2 className="font-pixel flex min-w-0 items-center gap-2 text-base leading-5 text-text-primary">
          {/* On a phone the month and the two arrows fill the line. */}
          <PixelTile name="calendar" className="max-sm:hidden" />
          <span>
            {formatMonth(year, month)}
            {loading && (
              <span className="ml-2 text-text-muted">…</span>
            )}
          </span>
        </h2>
        <div className="flex items-center gap-2 pr-1">
          <button
            onClick={prevMonth}
            className="pixel-btn pixel-btn-sm pixel-btn-quiet pixel-brackets"
            aria-label="Mes anterior"
          >
            <PixelIcon name="arrowRight" className="-scale-x-100" />
          </button>
          <button
            onClick={nextMonth}
            className="pixel-btn pixel-btn-sm pixel-btn-quiet pixel-brackets"
            aria-label="Mes siguiente"
          >
            <PixelIcon name="arrowRight" />
          </button>
        </div>
        </div>
      </div>

      {/* Day-of-week headers */}
      <div className="grid grid-cols-7 gap-0.5">
        {DAY_ABBR.map((label) => (
          <div
            key={label}
            className="text-center text-xs uppercase text-text-muted py-1"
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
          className={`grid grid-cols-7 gap-0.5 transition-opacity ${ready ? "" : "opacity-50 delay-200"}`}
        >
          {days.map((day) => {
            const tasks: DayTask[] = dayTaskMap[day.dateKey] ?? [];
            // Only what is left to do is listed, and what is done is counted: a week that is
            // finished takes one line per day, so today is in sight without scrolling, and
            // there is room for a task's name at a size that can be read.
            const toDo = tasks.filter((dt) => !dt.task.done);
            const doneCount = tasks.length - toDo.length;
            const visibleTasks = toDo.slice(0, MAX_DAY_TASKS);
            const overflow = toDo.length - visibleTasks.length;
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
                  "pixel-box relative flex flex-col gap-0.5 p-1.5 text-left min-h-[56px]",
                  "hover:[--box-fill:var(--dim)]",
                  day.isToday
                    ? "[--box-frame:var(--accent)] [--box-fill:var(--accent-shadow)]"
                    : "[--box-frame:var(--dim)]",
                  !day.isCurrentMonth ? "opacity-40" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span
                  className={[
                    "font-pixel text-base leading-4",
                    day.isToday ? "text-text-primary" : "text-text-secondary",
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
                        className="size-2 border-2"
                        style={{ borderColor: track.color, backgroundColor: done ? track.color : "transparent" }}
                      />
                    ))}
                    {hiddenDots > 0 && (
                      <span className="text-[11px] leading-none text-text-muted">+{hiddenDots}</span>
                    )}
                  </div>
                )}

                {/* sm+: the first tasks of the day still to do, and how many are done */}
                <div data-day-tasks className="hidden sm:flex flex-col gap-0.5 mt-0.5">
                  {visibleTasks.map((dt) => (
                    <div key={dt.task.id} data-day-task className="flex items-start gap-1">
                      <div
                        className="mt-1.5 shrink-0 size-1"
                        style={{ backgroundColor: dt.track.color }}
                      />
                      <span className="line-clamp-2 min-w-0 text-xs leading-4 break-words text-accent-soft">
                        {dt.task.text}
                      </span>
                    </div>
                  ))}
                  {overflow > 0 && (
                    <span className="text-[11px] text-text-muted leading-4">
                      +{overflow} más
                    </span>
                  )}
                  {doneCount > 0 && (
                    <span data-day-done className="flex items-center gap-1 text-[11px] leading-4 text-done tabular-nums">
                      <PixelIcon name="check" scale={1} />
                      {doneCount} {doneCount === 1 ? "hecha" : "hechas"}
                    </span>
                  )}
                </div>

                {/* sm+: done-habit dots */}
                {doneStatuses.length > 0 && (
                  <div className="hidden sm:flex flex-wrap gap-0.5 mt-auto pt-0.5">
                    {doneStatuses.map((s) => (
                      <div
                        key={s.track.id}
                        className="size-1.5"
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
