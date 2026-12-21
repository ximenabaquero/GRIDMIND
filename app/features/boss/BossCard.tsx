"use client";
import { useMemo } from "react";
import { motion } from "framer-motion";
import { useTrackStore } from "@/app/store/trackStore";
import { useGridStore } from "@/app/store/gridStore";
import { useBossStore } from "@/app/store/bossStore";
import { getBossForWeek } from "./bosses";
import { BOSS_TIER_DISPLAY } from "./bossTierDisplay";
import { isWeekBefore } from "@/app/lib/types";
import { getTodayLocal } from "@/app/lib/today";
import { computeBossWeek, isSettledBossWeek } from "@/app/lib/bossResults";

/** Past results shown in the current week's mini history. */
const HISTORY_LENGTH = 4;

export function BossCard() {
  const { tracks } = useTrackStore();
  const { cells, weekId } = useGridStore();
  // Past results come from the `boss_results` table (see bossStore), never from localStorage.
  const { results, status: historyStatus } = useBossStore();
  const todayWeekId = getTodayLocal().weekId;
  const isCurrentWeek = weekId === todayWeekId;
  const isPastWeek = isWeekBefore(weekId, todayWeekId);
  const isFutureWeek = !isCurrentWeek && !isPastWeek;

  // Settled result of the past week in view. Missing while the history loads, if it
  // failed to load, or for a week without tracks.
  const pastResult = isPastWeek ? (results[weekId] ?? null) : null;
  const pastTier = pastResult ? BOSS_TIER_DISPLAY[pastResult.tier] : null;

  // The newest settled results, oldest first for left-to-right display.
  const history = useMemo(
    () =>
      Object.values(results)
        .filter((r) => isSettledBossWeek(r.weekId, todayWeekId))
        .sort((a, b) => (isWeekBefore(a.weekId, b.weekId) ? -1 : 1))
        .slice(-HISTORY_LENGTH),
    [results, todayWeekId]
  );

  // The live fight of the current week, with the same formula and the same tracks rule
  // that will settle it once it ends.
  const { boss, hpPct, doneCells, totalTarget, defeated } = useMemo(() => {
    const boss = getBossForWeek(weekId);
    const live = computeBossWeek(
      weekId,
      tracks,
      Object.values(cells).filter((c) => c.status === "done")
    );
    const doneCells = live?.doneCells ?? 0;
    const totalTarget = live?.totalTarget ?? 0;
    const hpPct =
      totalTarget > 0
        ? Math.max(0, ((totalTarget - doneCells) / totalTarget) * 100)
        : 100;
    return { boss, hpPct, doneCells, totalTarget, defeated: live?.tier === "victory" };
  }, [cells, tracks, weekId]);

  const hpColor =
    hpPct > 60 ? "#EF4444" : hpPct > 25 ? "#F59E0B" : "#10B981";

  const currentDefeated = isCurrentWeek && defeated;

  return (
    <div className="col-span-3 relative flex items-center gap-3 bg-bg-surface border border-border rounded-xl p-3 overflow-hidden">
      {/* Colored top accent */}
      <div
        className="absolute inset-x-0 top-0 h-[2px] rounded-t-xl transition-colors duration-700"
        style={{
          backgroundColor: isFutureWeek
            ? "rgba(139,92,246,0.4)"
            : isPastWeek
              ? (pastTier?.color ?? "#6B7280")
              : hpColor,
        }}
      />

      {/* Boss emoji */}
      <motion.div
        key={String(currentDefeated)}
        className="text-3xl flex-shrink-0 select-none"
        animate={currentDefeated ? { rotate: [0, -10, 10, -10, 0], scale: [1, 1.1, 1] } : {}}
        transition={{ duration: 0.5 }}
      >
        {isPastWeek
          ? (pastTier?.emoji ?? boss.emoji)
          : currentDefeated ? BOSS_TIER_DISPLAY.victory.emoji : boss.emoji}
      </motion.div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-0.5">
          <p className="text-xs font-semibold text-text-primary truncate">
            {isPastWeek
              ? (pastTier?.cardLabel ?? boss.name)
              : currentDefeated ? "¡Derrotado!" : boss.name}
          </p>
          {isFutureWeek ? (
            <span className="ml-2 flex-shrink-0 text-[9px] font-semibold uppercase tracking-widest px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-400 border border-violet-500/25">
              Upcoming
            </span>
          ) : isPastWeek ? (
            pastResult && (
              <p className="text-[10px] text-text-muted ml-2 flex-shrink-0 tabular-nums">
                {pastResult.doneCells}/{pastResult.totalTarget}
              </p>
            )
          ) : (
            <p className="text-[10px] text-text-muted ml-2 flex-shrink-0 tabular-nums">
              {doneCells}/{totalTarget}
            </p>
          )}
        </div>

        {isFutureWeek ? (
          <p className="text-[10px] text-text-muted mb-1.5 truncate">{boss.flavor}</p>
        ) : isPastWeek ? (
          pastResult ? (
            <p className="text-[10px] mb-1.5" style={{ color: pastTier?.color }}>
              {pastResult.pct}% de daño infligido
            </p>
          ) : (
            <p className="text-[10px] text-text-muted mb-1.5 truncate">
              {historyStatus === "loading" ? "Calculando el resultado…" : boss.flavor}
            </p>
          )
        ) : (
          <p className="text-[10px] text-text-muted mb-1.5 truncate">
            {currentDefeated ? "Has completado la semana" : boss.flavor}
          </p>
        )}

        {/* HP bar — only for current week */}
        {isCurrentWeek && (
          <div className="h-1.5 bg-white/8 rounded-full overflow-hidden">
            <motion.div
              className="h-full rounded-full"
              style={{ backgroundColor: hpColor }}
              animate={{ width: `${hpPct}%` }}
              transition={{ type: "spring", stiffness: 80, damping: 18 }}
            />
          </div>
        )}

        {/* Mini history (only on current week) */}
        {isCurrentWeek && (
          <div className="flex items-center gap-1.5 mt-1.5">
            <span className="text-[9px] text-text-muted uppercase tracking-widest">Historial</span>
            {history.map((result) => {
              const tier = BOSS_TIER_DISPLAY[result.tier];
              return (
                <span
                  key={result.weekId}
                  className="text-[11px] font-bold"
                  style={{ color: tier.color }}
                  title={`${getBossForWeek(result.weekId).name} — ${result.pct}%`}
                >
                  {tier.icon}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* HP label — only current week */}
      {isCurrentWeek && (
        <p
          className="text-[10px] uppercase tracking-widest font-semibold flex-shrink-0"
          style={{ color: `${hpColor}99` }}
        >
          HP
        </p>
      )}
    </div>
  );
}
