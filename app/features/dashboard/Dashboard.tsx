"use client";
import { useMemo } from "react";
import { isWeekBefore } from "@/app/lib/types";
import type { Cell, Track } from "@/app/lib/types";
import { useTrackStore, TRACKS_LOAD_ERROR } from "@/app/store/trackStore";
import { useGridStore } from "@/app/store/gridStore";
import { useBossStore } from "@/app/store/bossStore";
import { BossCard } from "@/app/features/boss/BossCard";
import { isSettledBossWeek } from "@/app/lib/bossResults";
import { getTodayLocal, type TodayLocal } from "@/app/lib/today";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

/** Shown instead of the boss when the tracks failed to load, so the page never sits
 *  empty without a reason. Stays up (button busy) while a retry is in flight. */
function TracksLoadError({ message, retrying, onRetry }: { message: string; retrying: boolean; onRetry: () => void }) {
  return (
    <div className="pixel-box pixel-box-danger flex flex-wrap items-center gap-3 p-4">
      <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center bg-danger text-black">
        <PixelIcon name="bang" />
      </span>
      <p className="flex-1 min-w-[12rem] text-sm text-text-secondary leading-snug">{message}</p>
      <PixelButton onClick={onRetry} disabled={retrying} className="ml-auto disabled:cursor-wait">
        {retrying ? "Reintentando…" : "Reintentar"}
      </PixelButton>
    </div>
  );
}

type StatTone = "value" | "good" | "muted";

const TONE_CLASS: Record<StatTone, string> = {
  value: "text-text-primary",
  good: "text-accent",
  muted: "text-text-muted",
};

interface Stat {
  /** What the HUD draws ("SEM"). */
  abbr: string;
  /** The whole name, for screen readers and the tooltip ("Semana"). */
  label: string;
  /** null: unknown, because it is loading. */
  value: string | null;
  /** The detail under the number: read after it, and shown in the tooltip. */
  sub: string;
  tone?: StatTone;
  /** A state, not a measure ("Cerrada"): drawn without the colon. */
  bare?: boolean;
}

/** What a stat shows instead of its number when its data failed to load. */
const NO_DATA = { value: "—", sub: "Sin datos", tone: "muted" } satisfies Partial<Stat>;

/** Holds the place of a number while it loads. It shows late: most loads take ~200 ms,
 *  and flashing a block in each one would be worse than a blank. */
function StatValueSkeleton() {
  return (
    <>
      <span className="sr-only">Cargando</span>
      <span aria-hidden="true" className="transition-opacity duration-200 delay-200 starting:opacity-0">
        <span className="block h-3 w-8 bg-dim animate-pulse" />
      </span>
    </>
  );
}

interface WeekStats {
  pct: number;
  doneCells: number;
  totalTarget: number;
  practiceMinutes: number;
  /** Tracks still short of their weekly target that have nothing done today. Only
   *  counted in the current week. */
  remaining: number;
  weekState: "past" | "current" | "future";
}

/** The numbers of the HUD. Only the cells of `tracks` (the active ones) count, the same
 *  tracks that add up to the target. The cells of an archived track stay in the week, and
 *  counting them against a target it no longer adds to gave more than 100 %. */
export function computeWeekStats(
  cells: readonly Cell[],
  tracks: readonly Track[],
  weekId: string,
  today: Pick<TodayLocal, "weekId" | "dayIndex">
): WeekStats {
  const activeIds = new Set(tracks.map((t) => t.id));
  const doneCells = cells.filter(
    (c) => c.weekId === weekId && c.status === "done" && activeIds.has(c.trackId)
  );
  const totalTarget = tracks.reduce((a, t) => a + t.weeklyTarget, 0);
  const pct = totalTarget > 0 ? Math.round((doneCells.length / totalTarget) * 100) : 0;

  const practiceTracks = tracks.filter((t) => t.config.kind === "session-based");
  const practiceMinutes = doneCells
    .filter((c) => practiceTracks.some((t) => t.id === c.trackId))
    .reduce((acc, c) => acc + Math.floor((c.session?.duration ?? 0) / 60), 0);

  const weekState =
    weekId === today.weekId ? "current" : isWeekBefore(weekId, today.weekId) ? "past" : "future";
  const remaining =
    weekState === "current"
      ? tracks.filter((t) => {
          const trackDone = doneCells.filter((c) => c.trackId === t.id);
          return trackDone.length < t.weeklyTarget && !trackDone.some((c) => c.dayIndex === today.dayIndex);
        }).length
      : 0;

  return { pct, doneCells: doneCells.length, totalTarget, practiceMinutes, remaining, weekState };
}

/** The player's level: 1 plus the weekly bosses defeated (a settled week with the
 *  "victory" tier) in the history the app keeps. null while the history loads or if it
 *  failed to load. Nothing is stored for it. */
function usePlayerLevel(): number | null {
  const { results, status } = useBossStore();
  const todayWeekId = getTodayLocal().weekId;
  return useMemo(() => {
    if (status !== "ready") return null;
    const victories = Object.values(results).filter(
      (r) => r.tier === "victory" && isSettledBossWeek(r.weekId, todayWeekId)
    );
    return 1 + victories.length;
  }, [results, status, todayWeekId]);
}

/** The status line of the header: level and the week's numbers, as in a game's HUD. */
export function HudStats() {
  const { tracks, status, error } = useTrackStore();
  const { cells, weekId, loading, loadError } = useGridStore();
  const bossStatus = useBossStore((s) => s.status);
  const level = usePlayerLevel();
  // While the week loads, or if it failed, `cells` is empty because it is unknown: nothing
  // computed from it can be shown. `loadError` stays set while a retry is in flight, so
  // the stats keep saying "Sin datos" next to the grid's notice until the week loads.
  const weekKnown = !loading && !loadError;
  const tracksReady = status === "ready";
  // The tracks failed to load (the notice with "Reintentar" is below, see Dashboard).
  const tracksFailed = status === "error" || (status === "loading" && !!error);

  const stats = useMemo(
    () => computeWeekStats(Object.values(cells), tracks, weekId, getTodayLocal()),
    [cells, tracks, weekId]
  );

  const known = tracksReady && weekKnown;
  const todayDone = known && stats.remaining === 0;
  const weekStats: Stat[] = [
    {
      abbr: "Sem",
      label: "Semana",
      value: known ? `${stats.pct}%` : null,
      sub: `${known ? stats.doneCells : "—"}/${tracksReady ? stats.totalTarget : "—"} casillas`,
    },
    stats.weekState === "current"
      ? {
          abbr: "Falta",
          label: "Hoy falta",
          value: !known ? null : todayDone ? "Nada" : `${stats.remaining}`,
          sub: todayDone
            ? "todo al día"
            : known && stats.remaining === 1 ? "track pendiente" : "tracks pendientes",
          tone: todayDone ? "good" : "value",
        }
      : {
          abbr: stats.weekState === "past" ? "Cerrada" : "Próxima",
          label: stats.weekState === "past" ? "Cerrada" : "Próxima",
          value: "—",
          sub: stats.weekState === "past" ? "ya terminó" : "aún no empieza",
          tone: "muted",
          bare: true,
        },
    {
      abbr: "Prác",
      label: "Práctica",
      value: known ? `${stats.practiceMinutes}m` : null,
      sub: "esta semana",
    },
  ];
  const all: Stat[] = [
    {
      abbr: "Lvl",
      label: "Nivel",
      value: level !== null ? `${level}` : "—",
      sub: level !== null ? "1 más los jefes semanales derrotados" : bossStatus === "error" ? "Sin datos" : "Cargando",
      tone: level !== null ? "value" : "muted",
      bare: true,
    },
    ...weekStats.map((stat): Stat =>
      stat.value === null && (tracksFailed || (tracksReady && !!loadError)) ? { ...stat, ...NO_DATA } : stat
    ),
  ];

  return (
    <ul
      aria-label="Estado"
      aria-busy={loading || !tracksReady}
      className="font-pixel flex w-full items-start justify-between gap-x-3 text-base leading-5 md:w-auto md:items-center md:justify-end md:gap-x-0"
    >
      {all.map((stat, i) => (
        <li
          key={stat.label}
          title={`${stat.label}: ${stat.value ?? "…"} · ${stat.sub}`}
          className="flex flex-col md:flex-row md:items-center md:gap-x-2"
        >
          {/* Between two stats on the one-line HUD: a square dot. */}
          {i > 0 && <span aria-hidden="true" className="hidden size-1 bg-text-muted md:mr-1 md:ml-3 md:block" />}
          <span aria-hidden="true" className="text-accent">
            {stat.abbr}
            {!stat.bare && <span className="hidden md:inline">:</span>}
          </span>
          <span className="sr-only">{stat.label}: </span>
          <span className={`flex min-h-5 items-center tabular-nums ${TONE_CLASS[stat.tone ?? "value"]}`}>
            {stat.value ?? <StatValueSkeleton />}
          </span>
          <span className="sr-only">, {stat.sub}</span>
        </li>
      ))}
    </ul>
  );
}

/** The weekly boss, or the notice that the tracks couldn't be loaded. */
export function Dashboard() {
  const { status, error, retry } = useTrackStore();

  if (status === "error" || (status === "loading" && error)) {
    return (
      <TracksLoadError message={error ?? TRACKS_LOAD_ERROR} retrying={status === "loading"} onRetry={retry} />
    );
  }
  if (status !== "ready") {
    return <div aria-hidden="true" className="pixel-border-lavender h-[92px] animate-pulse" />;
  }
  return <BossCard />;
}
