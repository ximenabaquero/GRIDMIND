"use client";
import { getWeekDates, getWeekId } from "@/app/lib/types";
import { getTodayLocal } from "@/app/lib/today";
import { DAY_ABBREVIATIONS, formatWeekRange } from "./gridLabels";

interface WeekNavProps {
  weekId: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  /** Extra controls at the end of the header row (e.g. the mobile Reorder toggle). */
  actions?: React.ReactNode;
}

export function WeekNav({ weekId, onPrev, onNext, onToday, actions }: WeekNavProps) {
  const dates = getWeekDates(weekId);
  const currentWeekId = getWeekId(new Date());
  const isCurrentWeek = weekId === currentWeekId;
  // formatWeekRange always ends in the year.
  const year = ` ${dates[6].getUTCFullYear()}`;
  const range = formatWeekRange(weekId).slice(0, -year.length);

  return (
    <div className="flex flex-col gap-2">
      {/* Header row — one line from 360px up: compact ‹ / › controls on mobile, and no year in
          the current week. The dates are never cut: if something doesn't fit (a narrower
          screen, larger text), the badge goes below them, and then the controls. */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex flex-1 min-w-min flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-3">
          <h2 className="text-sm font-semibold text-text-primary whitespace-nowrap">
            {range}
            <span className={isCurrentWeek ? "hidden sm:inline" : undefined}>{year}</span>
          </h2>
          {isCurrentWeek && (
            <span className="shrink-0 whitespace-nowrap text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-white/8 text-text-secondary">
              Esta semana
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isCurrentWeek && (
            <button
              onClick={onToday}
              className="whitespace-nowrap text-[11px] font-medium px-2 py-1 rounded-full bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/25 hover:border-violet-500/40 transition-colors"
            >
              Hoy
            </button>
          )}
          <button
            onClick={onPrev}
            aria-label="Semana anterior"
            title="Semana anterior"
            className="whitespace-nowrap text-[11px] font-medium px-2.5 sm:px-2 py-1 rounded-full bg-white/8 hover:bg-white/12 text-text-secondary hover:text-text-primary border border-white/10 hover:border-white/20 transition-colors"
          >
            <span aria-hidden="true" className="sm:hidden">‹</span>
            <span aria-hidden="true" className="hidden sm:inline">← Anterior</span>
          </button>
          <button
            onClick={onNext}
            aria-label="Semana siguiente"
            title="Semana siguiente"
            className="whitespace-nowrap text-[11px] font-medium px-2.5 sm:px-2 py-1 rounded-full bg-white/8 hover:bg-white/12 text-text-secondary hover:text-text-primary border border-white/10 hover:border-white/20 transition-colors"
          >
            <span aria-hidden="true" className="sm:hidden">›</span>
            <span aria-hidden="true" className="hidden sm:inline">Siguiente →</span>
          </button>
          {actions}
        </div>
      </div>

      {/* Day labels + dates */}
      <div className="flex items-center gap-2 sm:gap-3">
        <div className="hidden sm:block w-[10px] shrink-0" /> {/* spacer matching drag handle */}
        <div className="w-11 sm:w-[130px] shrink-0" /> {/* spacer matching track label */}
        <div className="flex-1 grid grid-cols-7 gap-1 sm:gap-1.5">
          {dates.map((date, i) => {
            const isToday =
              isCurrentWeek &&
              getTodayLocal().dayIndex === i; // local time, Mon=0..Sun=6
            return (
              <div key={i} className={`flex flex-col items-center gap-0.5 rounded-md py-1 ${isToday ? "bg-white/6" : ""}`}>
                <span
                  className={`text-[11px] font-semibold uppercase tracking-wide leading-none ${
                    isToday ? "text-violet-300" : "text-text-muted"
                  }`}
                >
                  {DAY_ABBREVIATIONS[i]}
                </span>
                <span
                  className={`text-[12px] leading-none ${
                    isToday
                      ? "text-violet-200 font-bold"
                      : "text-text-muted"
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
