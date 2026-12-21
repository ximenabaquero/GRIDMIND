"use client";
import { useMemo } from "react";
import { isWeekBefore } from "@/app/lib/types";
import { useTrackStore, TRACKS_LOAD_ERROR } from "@/app/store/trackStore";
import { useGridStore } from "@/app/store/gridStore";
import { BossCard } from "@/app/features/boss/BossCard";
import { getTodayLocal } from "@/app/lib/today";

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

export function Dashboard() {
  const { tracks, status, error, retry } = useTrackStore();
  const { cells, weekId } = useGridStore();

  const stats = useMemo(() => {
    const weekCells = Object.values(cells).filter((c) => c.weekId === weekId);
    const doneCells = weekCells.filter((c) => c.status === "done");
    const totalTarget = tracks.reduce((a, t) => a + t.weeklyTarget, 0);
    const pct = totalTarget > 0 ? Math.round((doneCells.length / totalTarget) * 100) : 0;

    const practiceTracks = tracks.filter((t) => t.config.kind === "session-based");
    const practiceMinutes = doneCells
      .filter((c) => practiceTracks.some((t) => t.id === c.trackId))
      .reduce((acc, c) => acc + Math.floor((c.session?.duration ?? 0) / 60), 0);

    const { dayIndex: todayIndex, weekId: todayWeekId } = getTodayLocal();
    // "Today left" only applies to the current week: tracks still short of their weekly
    // target that have nothing done today.
    const weekState: "past" | "current" | "future" =
      weekId === todayWeekId ? "current" : isWeekBefore(weekId, todayWeekId) ? "past" : "future";
    const remaining =
      weekState === "current"
        ? tracks.filter((t) => {
            const trackDone = doneCells.filter((c) => c.trackId === t.id);
            return trackDone.length < t.weeklyTarget && !trackDone.some((c) => c.dayIndex === todayIndex);
          }).length
        : 0;

    return { pct, doneCells: doneCells.length, totalTarget, practiceMinutes, remaining, weekState };
  }, [cells, tracks, weekId]);

  if (status === "error" || (status === "loading" && error)) {
    return (
      <TracksLoadError message={error ?? TRACKS_LOAD_ERROR} retrying={status === "loading"} onRetry={retry} />
    );
  }
  if (status !== "ready") return <DashboardSkeleton />;

  const tiles = [
    {
      label: "Week",
      value: `${stats.pct}%`,
      sub: `${stats.doneCells}/${stats.totalTarget} squares`,
      color: "#8B5CF6",
    },
    stats.weekState === "current"
      ? {
          label: "Today left",
          value: stats.remaining === 0 ? "Done" : `${stats.remaining}`,
          sub: stats.remaining === 0 ? "All clear" : "tracks remaining",
          color: stats.remaining === 0 ? "#10B981" : "#F59E0B",
        }
      : {
          label: stats.weekState === "past" ? "Closed" : "Upcoming",
          value: "—",
          sub: stats.weekState === "past" ? "past week" : "not started yet",
          color: "#6B7280",
        },
    {
      label: "Practice",
      value: stats.practiceMinutes > 0 ? `${stats.practiceMinutes}m` : "—",
      sub: "this week",
      color: "#3B82F6",
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-2">
      {tiles.map((tile) => (
        <div
          key={tile.label}
          className="relative flex flex-col gap-1.5 bg-bg-surface border border-border rounded-xl p-3 overflow-hidden"
        >
          <div
            className="absolute inset-x-0 top-0 h-[2px] rounded-t-xl"
            style={{ backgroundColor: tile.color }}
          />
          <p className="text-[10px] uppercase tracking-widest font-semibold mt-0.5" style={{ color: `${tile.color}99` }}>
            {tile.label}
          </p>
          <p
            className="text-[26px] font-bold leading-none tabular-nums"
            style={{ color: tile.color }}
          >
            {tile.value}
          </p>
          <p className="text-[10px] text-text-muted leading-tight">{tile.sub}</p>
        </div>
      ))}
      <BossCard />
    </div>
  );
}
