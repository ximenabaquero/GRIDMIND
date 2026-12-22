"use client";
import { useMemo } from "react";
import { isWeekBefore } from "@/app/lib/types";
import type { Cell, Track } from "@/app/lib/types";
import { useTrackStore, TRACKS_LOAD_ERROR } from "@/app/store/trackStore";
import { useGridStore } from "@/app/store/gridStore";
import { BossCard } from "@/app/features/boss/BossCard";
import { getTodayLocal, type TodayLocal } from "@/app/lib/today";

const TILE_COLORS = ["#8B5CF6", "#F59E0B", "#3B82F6"];

function DashboardSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-2">
      {TILE_COLORS.map((color, i) => (
        <div
          key={i}
          className="relative flex flex-col gap-1.5 bg-bg-surface border border-border rounded-xl p-3 overflow-hidden"
        >
          <div className="absolute inset-x-0 top-0 h-[2px] rounded-t-xl" style={{ backgroundColor: color }} />
          <div className="h-2.5 w-10 rounded bg-white/5 animate-pulse mt-0.5" />
          <div className="h-7 w-14 rounded bg-white/5 animate-pulse" />
          <div className="h-2 w-16 rounded bg-white/5 animate-pulse" />
        </div>
      ))}
    </div>
  );
}

/** Shown instead of the stats when the tracks failed to load, so the page never sits
 *  empty without a reason. Stays up (button busy) while a retry is in flight. */
function TracksLoadError({ message, retrying, onRetry }: { message: string; retrying: boolean; onRetry: () => void }) {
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
      <p className="flex-1 min-w-[12rem] text-sm text-text-secondary leading-snug">{message}</p>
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

/** Gray of what doesn't apply (a week that isn't the current one) or is unknown. */
const NEUTRAL_COLOR = "#6B7280";

interface Tile {
  label: string;
  /** null: unknown, because the week is loading or failed to load. */
  value: string | null;
  sub: string;
  color: string;
}

/** What a tile shows instead of its number when the week failed to load. */
const NO_DATA = { value: "—", sub: "Sin datos", color: NEUTRAL_COLOR } satisfies Partial<Tile>;

/** Holds the place of a number while the week loads. It fades in late: most loads take
 *  ~200 ms, and flashing a gray bar in each one would be worse than a blank. */
function TileValueSkeleton() {
  return (
    <>
      <span className="sr-only">Cargando</span>
      <span aria-hidden="true" className="transition-opacity duration-200 delay-200 starting:opacity-0">
        <span className="block h-5 w-12 rounded bg-white/8 animate-pulse" />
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

/** The numbers of the tiles. Only the cells of `tracks` (the active ones) count, the same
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

export function Dashboard() {
  const { tracks, status, error, retry } = useTrackStore();
  const { cells, weekId, loading, loadError } = useGridStore();
  // While the week loads, or if it failed, `cells` is empty because it is unknown: nothing
  // computed from it can be shown. `loadError` stays set while a retry is in flight, so
  // the tiles keep saying "Sin datos" next to the grid's notice until the week loads.
  const weekKnown = !loading && !loadError;

  const stats = useMemo(
    () => computeWeekStats(Object.values(cells), tracks, weekId, getTodayLocal()),
    [cells, tracks, weekId]
  );

  if (status === "error" || (status === "loading" && error)) {
    return (
      <TracksLoadError message={error ?? TRACKS_LOAD_ERROR} retrying={status === "loading"} onRetry={retry} />
    );
  }
  if (status !== "ready") return <DashboardSkeleton />;

  const todayDone = weekKnown && stats.remaining === 0;
  const tiles: Tile[] = [
    {
      label: "Semana",
      value: weekKnown ? `${stats.pct}%` : null,
      sub: `${weekKnown ? stats.doneCells : "—"}/${stats.totalTarget} casillas`,
      color: "#8B5CF6",
    },
    stats.weekState === "current"
      ? {
          label: "Hoy falta",
          value: !weekKnown ? null : todayDone ? "Nada" : `${stats.remaining}`,
          sub: todayDone
            ? "todo al día"
            : weekKnown && stats.remaining === 1 ? "track pendiente" : "tracks pendientes",
          color: !weekKnown ? NEUTRAL_COLOR : todayDone ? "#10B981" : "#F59E0B",
        }
      : {
          label: stats.weekState === "past" ? "Cerrada" : "Próxima",
          value: "—",
          sub: stats.weekState === "past" ? "ya terminó" : "aún no empieza",
          color: NEUTRAL_COLOR,
        },
    {
      label: "Práctica",
      value: weekKnown ? `${stats.practiceMinutes}m` : null,
      sub: "esta semana",
      color: "#3B82F6",
    },
  ].map((tile) => (tile.value === null && loadError ? { ...tile, ...NO_DATA } : tile));

  return (
    <div className="grid grid-cols-3 gap-2" aria-busy={loading}>
      {tiles.map((tile) => (
        <div
          key={tile.label}
          className="relative flex flex-col gap-1.5 bg-bg-surface border border-border rounded-xl px-2.5 py-3 sm:px-3 overflow-hidden"
        >
          <div
            className="absolute inset-x-0 top-0 h-[2px] rounded-t-xl"
            style={{ backgroundColor: tile.color }}
          />
          <p className="text-[11px] uppercase tracking-widest font-semibold mt-0.5" style={{ color: `${tile.color}99` }}>
            {tile.label}
          </p>
          <p
            className="flex h-[26px] items-center text-[26px] font-bold leading-none tabular-nums"
            style={{ color: tile.color }}
          >
            {tile.value ?? <TileValueSkeleton />}
          </p>
          {/* Tighter on phones, so that "tracks pendientes" keeps to one line down to 360px. */}
          <p className="text-[11px] text-text-muted leading-tight tracking-[-0.03em] sm:tracking-normal">{tile.sub}</p>
        </div>
      ))}
      <BossCard />
    </div>
  );
}
