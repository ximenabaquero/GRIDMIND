"use client";
import { useEffect, useMemo } from "react";
import type { CSSProperties, ReactNode } from "react";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelMeter } from "@/app/components/pixel/PixelMeter";
import { PixelTile } from "@/app/components/pixel/PixelTile";
import { buildGymOverview, gymWeekKey, type GymOverview, type GymWeekSummary } from "@/app/lib/gymSummary";
import { getTodayLocal, type TodayLocal } from "@/app/lib/today";
import { useGymStore, type GymStatus } from "@/app/store/gymStore";
import {
  formatDayShort,
  formatGymUpdated,
  formatRecord,
  formatStreak,
  formatVolume,
  gymDayLabel,
  gymWeekDays,
  type GymDay,
} from "./gymCardText";

export const GYM_TITLE = "Gimnasio";
export const GYM_NO_DATA = "Aún sin datos: abre el gym tracker con esta cuenta y con conexión.";
export const GYM_READ_ERROR = "No se pudo leer el gimnasio.";

/** The frame of the card. `data-gym-card` names the state. The card is laid out by its own
 *  width, not the screen's (`@xl`: 576px): it is narrow in the side panel's column and on a
 *  phone, wide under the calendar. */
function Frame({ state, children }: { state: "ready" | "error"; children: ReactNode }) {
  return (
    <div className="@container">
      <div
        role="group"
        aria-label={GYM_TITLE}
        data-gym-card={state}
        className="pixel-border-lavender flex items-start gap-3 px-1 @xl:items-center @xl:gap-4 @xl:px-2"
      >
        {children}
      </div>
    </div>
  );
}

/** A line of the narrator, as in the boss's card. */
function Narration({ children }: { children: ReactNode }) {
  return (
    <p className="col-span-2 text-xs leading-4 text-text-secondary break-words">
      <span aria-hidden="true" className="text-accent">* </span>
      {children}
    </p>
  );
}

/** The gem of a day, in the grid's own language: cut stone, diamond, socket or dotted. */
function dayGem(day: GymDay): { className: string; style?: CSSProperties } {
  if (day.state === "done") return { className: "pixel-gem-done", style: { "--gem-mark": "none" } as CSSProperties };
  if (day.state === "started") return { className: "pixel-gem-progress" };
  const today = day.isToday ? ({ "--gem-frame": "#FFFFFF" } as CSSProperties) : undefined;
  return { className: day.isFuture ? "pixel-gem-empty" : "pixel-gem-open", style: today };
}

function WeekStrip({ days }: { days: readonly GymDay[] }) {
  return (
    <ol aria-label="Días de esta semana" className="flex gap-1.5">
      {days.map((day, i) => {
        const gem = dayGem(day);
        return (
          <li key={i} title={gymDayLabel(day)} className="flex flex-col items-center gap-0.5">
            <span aria-hidden="true" className={`text-[11px] leading-3 ${day.isToday ? "text-text-primary" : "text-text-muted"}`}>
              {day.letter}
            </span>
            <span aria-hidden="true" className={`block size-5 ${gem.className}`} style={gem.style} />
            <span className="sr-only">{gymDayLabel(day)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Overview({ overview, todayKey }: { overview: GymOverview; todayKey: string }) {
  const days = gymWeekDays(overview, todayKey);
  const done = overview.completedDates.length;
  const { goalDays, streakWeeks, records } = overview;
  const trainedThisWeek = done > 0 || overview.startedDates.length > 0;
  const updated = formatGymUpdated(overview.updatedAt);

  return (
    <Frame state="ready">
      <PixelTile name="dumbbell" size={32} className="mt-0.5 @xl:hidden" />
      <PixelTile name="dumbbell" size={64} className="@max-xl:hidden" />

      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
        {/* The title and, next to it, how fresh the numbers are. */}
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 className="font-pixel text-base leading-5 text-text-primary">{GYM_TITLE}</h2>
          <p title="Datos del gym tracker" className="text-[11px] leading-4 text-text-muted">
            <span className="sr-only">Datos del gym tracker</span>
            {updated && (
              <>
                <span className="sr-only">, </span>actualizado {updated}
              </>
            )}
          </p>
        </div>
        {streakWeeks >= 1 ? (
          <p
            title={`Racha: ${formatStreak(streakWeeks)} cumpliendo la meta`}
            className="font-pixel flex items-center gap-1 text-base leading-5 text-accent whitespace-nowrap tabular-nums"
          >
            <PixelIcon name="flame" />
            <span className="sr-only">Racha: </span>
            {streakWeeks}
            <span aria-hidden="true">sem</span>
            <span className="sr-only">{streakWeeks === 1 ? " semana" : " semanas"} cumpliendo la meta</span>
          </p>
        ) : (
          <span />
        )}

        {/* The week: days against the goal, and which days. */}
        <div className="col-span-2 flex flex-wrap items-end gap-x-3 gap-y-1.5">
          <p className="font-pixel text-base leading-5 text-text-primary whitespace-nowrap tabular-nums">
            <span aria-hidden="true" className="text-accent">Días </span>
            <span className="sr-only">Días entrenados esta semana: </span>
            {done}/{goalDays}
            {overview.goalMet && <span className="text-accent"> ¡Meta!</span>}
          </p>
          <PixelMeter value={done} max={goalDays} tone="accent" cap={64} className="mb-1.5" />
          <WeekStrip days={days} />
        </div>

        <Narration>
          {trainedThisWeek ? (
            <>
              Volumen: {overview.volumeEstimated && <span title="Aproximado: alguna serie cuenta sus repeticiones previstas">≈</span>}
              {formatVolume(overview.volumeKg)}
              {overview.volumeEstimated && <span className="sr-only"> (aproximado)</span>}
              {overview.previousVolumeKg !== null && overview.previousVolumeKg > 0 && (
                <> · semana pasada: {formatVolume(overview.previousVolumeKg)}</>
              )}
            </>
          ) : (
            <>
              Aún no entrenas esta semana.
              {overview.lastWorkoutDate && <> Último entreno: {formatDayShort(overview.lastWorkoutDate)}.</>}
            </>
          )}
        </Narration>

        {records.length > 0 && (
          <Narration>
            <span className="text-text-primary">Récord: {formatRecord(records[0])}</span>
            {records.length > 1 && <> y {records.length - 1} más</>}
          </Narration>
        )}
      </div>
    </Frame>
  );
}

interface GymCardViewProps {
  weeks: readonly GymWeekSummary[];
  status: GymStatus;
  /** Whether data is expected: the gym had some the last time (see gymStore). */
  expected: boolean;
  today: Pick<TodayLocal, "weekId" | "dateKey">;
  onRetry: () => void;
}

/** The card in each of its states, from what the store holds. */
export function GymCardView({ weeks, status, expected, today, onRetry }: GymCardViewProps) {
  const overview = useMemo(() => buildGymOverview([...weeks], gymWeekKey(today.weekId)), [weeks, today.weekId]);

  if (status === "idle" || status === "loading") {
    // Its place is held only where the gym had data before: elsewhere nothing may come.
    return expected ? (
      <div aria-hidden="true" data-gym-card="loading" className="pixel-border-lavender h-[104px] animate-pulse" />
    ) : null;
  }
  if (status === "absent") return null;
  if (status === "error") {
    if (!expected) return null;
    return (
      <Frame state="error">
        <PixelTile name="dumbbell" size={32} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-[10rem] flex-1">
            <h2 className="font-pixel text-base leading-5 text-text-primary">{GYM_TITLE}</h2>
            <p className="text-xs leading-4 text-text-muted">{GYM_READ_ERROR}</p>
          </div>
          <PixelButton size="sm" onClick={onRetry}>
            Reintentar
          </PixelButton>
        </div>
      </Frame>
    );
  }
  if (!overview) {
    // Nothing to show yet: a note, not a card, so it doesn't take the room of one.
    return (
      <div role="group" aria-label={GYM_TITLE} data-gym-card="empty" className="flex items-start gap-2 px-1">
        <PixelIcon name="dumbbell" className="shrink-0 text-text-muted" />
        <p className="min-w-0 text-xs leading-4 text-text-muted">
          <span className="text-text-secondary">{GYM_TITLE}.</span> {GYM_NO_DATA}
        </p>
      </div>
    );
  }
  return <Overview overview={overview} todayKey={today.dateKey} />;
}

/** How the gym went this week, read from what the gym tracker wrote for this account
 *  (table `gym_week_summaries`). GridMind only reads it. The card draws nothing when the
 *  gym is not connected to this project, and only a note while it has no data. The page
 *  puts it with the side panel (see app/page.tsx). */
export function GymCard() {
  const { weeks, status, expected, load } = useGymStore();

  useEffect(() => {
    void useGymStore.getState().refreshIfStale();
    // The gym tracker writes while this page sits in the background: read again on the way back.
    const onVisible = () => {
      if (document.visibilityState === "visible") void useGymStore.getState().refreshIfStale();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  return <GymCardView weeks={weeks} status={status} expected={expected} today={getTodayLocal()} onRetry={() => void load()} />;
}
