"use client";
import { getWeekDates, getWeekId } from "@/app/lib/types";
import { getTodayLocal } from "@/app/lib/today";
import { DAY_ABBREVIATIONS, formatWeekRange } from "./gridLabels";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

interface WeekNavProps {
  weekId: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  /** What opens the header row, at its left (the page's view toggle). */
  lead?: React.ReactNode;
  /** Extra controls of the header row, after the dates (e.g. the mobile Reorder toggle). */
  actions?: React.ReactNode;
}

export function WeekNav({ weekId, onPrev, onNext, onToday, lead, actions }: WeekNavProps) {
  const dates = getWeekDates(weekId);
  const currentWeekId = getWeekId(new Date());
  const isCurrentWeek = weekId === currentWeekId;
  // formatWeekRange always ends in the year.
  const year = ` ${dates[6].getUTCFullYear()}`;
  const range = formatWeekRange(weekId).slice(0, -year.length);

  return (
    <div className="flex flex-col gap-2">
      {/* Header row: what leads it at the left and, at the right, the dates next to the
          week selector, a menu: "[<] [ESTA SEMANA] [>]". On a phone the selector takes its own
          line, arrows at the edges, and the dates (never cut) go next to the lead, or next to
          the extra controls when there are some: then the lead takes a line too, as the three
          don't fit in one. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {lead && <div className={actions ? "max-sm:w-full" : undefined}>{lead}</div>}
        {/* From `sm` up the dates and the selector are one piece, kept at the right. */}
        <div className="contents sm:ml-auto sm:flex sm:items-center sm:gap-x-3">
          <h2 className="font-pixel text-base leading-5 text-text-primary whitespace-nowrap">
            {range}
            <span className={isCurrentWeek ? "hidden sm:inline" : undefined}>{year}</span>
          </h2>
          {actions}
          <div className="flex items-center justify-between gap-x-2 pr-1 pb-1 max-sm:w-full">
            <button
              onClick={onPrev}
              aria-label="Semana anterior"
              title="Semana anterior"
              className="pixel-btn pixel-btn-sm pixel-btn-quiet pixel-brackets"
            >
              <PixelIcon name="arrowRight" className="-scale-x-100" />
            </button>
            {isCurrentWeek ? (
              <span className="font-pixel pixel-brackets flex min-h-8 items-center gap-2 px-1 text-base leading-5 text-accent whitespace-nowrap">
                Esta semana
              </span>
            ) : (
              <button onClick={onToday} className="pixel-btn pixel-btn-sm pixel-btn-primary pixel-brackets">
                Hoy
              </button>
            )}
            <button
              onClick={onNext}
              aria-label="Semana siguiente"
              title="Semana siguiente"
              className="pixel-btn pixel-btn-sm pixel-btn-quiet pixel-brackets"
            >
              <PixelIcon name="arrowRight" />
            </button>
          </div>
        </div>
      </div>

      {/* Day labels + dates, over the cells of GridRow: the same columns. */}
      <div className="flex items-center gap-2 sm:gap-3">
        <div className="hidden sm:block w-[10px] shrink-0" /> {/* spacer matching drag handle */}
        <div className="w-12 shrink-0 sm:w-auto sm:min-w-0 sm:flex-1" /> {/* spacer matching track label */}
        <div className="grid flex-1 grid-cols-7 sm:w-[328px] sm:flex-none sm:gap-2">
          {dates.map((date, i) => {
            const isToday =
              isCurrentWeek &&
              getTodayLocal().dayIndex === i; // local time, Mon=0..Sun=6
            return (
              <div
                key={i}
                className={`flex flex-col items-center gap-1 py-1.5 ${
                  isToday ? "pixel-box [--box-fill:var(--accent-shadow)] [--box-frame:var(--accent)]" : ""
                }`}
              >
                <span
                  className={`text-[11px] uppercase leading-none ${
                    isToday ? "text-accent-soft" : "text-text-muted"
                  }`}
                >
                  {DAY_ABBREVIATIONS[i]}
                </span>
                <span
                  className={`font-pixel text-base leading-4 ${
                    isToday ? "text-text-primary" : "text-text-secondary"
                  }`}
                >
                  {date.getUTCDate()}
                </span>
              </div>
            );
          })}
        </div>
        <div className="hidden sm:block w-12 shrink-0" /> {/* spacer matching progress bar */}
      </div>
    </div>
  );
}
