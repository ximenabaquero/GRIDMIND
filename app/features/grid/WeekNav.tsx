"use client";
import { getWeekDates, getWeekId, DAY_LABELS } from "@/app/lib/types";
import { getTodayLocal } from "@/app/lib/today";

interface WeekNavProps {
  weekId: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  /** Extra controls at the end of the header row (e.g. the mobile Reorder toggle). */
  actions?: React.ReactNode;
}

const MONTH_NAMES = [
  "Jan","Feb","Mar","Apr","May","Jun",
  "Jul","Aug","Sep","Oct","Nov","Dec",
];

export function WeekNav({ weekId, onPrev, onNext, onToday, actions }: WeekNavProps) {
  const dates = getWeekDates(weekId);
  const currentWeekId = getWeekId(new Date());
  const isCurrentWeek = weekId === currentWeekId;

  const start = dates[0];
  const end = dates[6];
  const startDay = start.getUTCDate();
  const endDay = end.getUTCDate();
  const label =
    start.getUTCMonth() === end.getUTCMonth()
      ? `${MONTH_NAMES[start.getUTCMonth()]} ${startDay} – ${endDay}, ${start.getUTCFullYear()}`
      : `${MONTH_NAMES[start.getUTCMonth()]} ${startDay} – ${MONTH_NAMES[end.getUTCMonth()]} ${endDay}, ${end.getUTCFullYear()}`;

  return (
    <div className="flex flex-col gap-2">
      {/* Header row — one line at every width: compact ‹ / › controls on mobile */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <h2 className="text-sm font-semibold text-text-primary truncate">{label}</h2>
          {isCurrentWeek && (
            <span className="shrink-0 whitespace-nowrap text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-white/8 text-text-secondary">
              This week
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isCurrentWeek && (
            <button
              onClick={onToday}
              className="whitespace-nowrap text-[10px] font-medium px-2 py-1 rounded-full bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/25 hover:border-violet-500/40 transition-colors"
            >
              Today
            </button>
          )}
          <button
            onClick={onPrev}
            aria-label="Prev week"
            title="Prev week"
            className="whitespace-nowrap text-[10px] font-medium px-2.5 sm:px-2 py-1 rounded-full bg-white/8 hover:bg-white/12 text-text-secondary hover:text-text-primary border border-white/10 hover:border-white/20 transition-colors"
          >
            <span aria-hidden="true" className="sm:hidden">‹</span>
            <span aria-hidden="true" className="hidden sm:inline">← Prev week</span>
          </button>
          <button
            onClick={onNext}
            aria-label="Next week"
            title="Next week"
            className="whitespace-nowrap text-[10px] font-medium px-2.5 sm:px-2 py-1 rounded-full bg-white/8 hover:bg-white/12 text-text-secondary hover:text-text-primary border border-white/10 hover:border-white/20 transition-colors"
          >
            <span aria-hidden="true" className="sm:hidden">›</span>
            <span aria-hidden="true" className="hidden sm:inline">Next week →</span>
          </button>
          {actions}
        </div>
      </div>

      {/* Day labels + dates */}
      <div className="flex items-center gap-2 sm:gap-3">
        <div className="hidden sm:block w-[10px] shrink-0" /> {/* spacer matching drag handle */}
        <div className="min-w-[44px] sm:min-w-[110px] shrink-0" /> {/* spacer matching track label */}
        <div className="flex-1 grid grid-cols-7 gap-1 sm:gap-1.5">
          {dates.map((date, i) => {
            const isToday =
              isCurrentWeek &&
              getTodayLocal().dayIndex === i; // local time, Mon=0..Sun=6
            return (
              <div key={i} className={`flex flex-col items-center gap-0.5 rounded-md py-1 ${isToday ? "bg-white/6" : ""}`}>
                <span
                  className={`text-[10px] font-semibold uppercase tracking-wide leading-none ${
                    isToday ? "text-violet-300" : "text-text-muted"
                  }`}
                >
                  {DAY_LABELS[i]}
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
