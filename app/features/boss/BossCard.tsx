"use client";
import { useMemo } from "react";
import { useTrackStore } from "@/app/store/trackStore";
import { useGridStore } from "@/app/store/gridStore";
import { useBossStore } from "@/app/store/bossStore";
import { bossStrain, useBossHits } from "@/app/store/bossHitStore";
import { useUIStore } from "@/app/store/uiStore";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelMeter } from "@/app/components/pixel/PixelMeter";
import { getBossForWeek, getMonsterForWeek } from "./bosses";
import { BOSS_TIER_DISPLAY } from "./bossTierDisplay";
import { BossPortrait } from "./BossPortrait";
import { isWeekBefore } from "@/app/lib/types";
import { getTodayLocal } from "@/app/lib/today";
import { computeBossWeek, isSettledBossWeek } from "@/app/lib/bossResults";

/** Past results shown in the current week's mini history. */
const HISTORY_LENGTH = 4;

/** A line of the narrator: monospace, with the "*" of RPG dialogs (decorative). */
function Narration({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <p className="col-span-2 text-xs leading-4 text-text-muted break-words" style={color ? { color } : undefined}>
      <span aria-hidden="true" className="text-accent">* </span>
      {children}
    </p>
  );
}

export function BossCard() {
  const { tracks } = useTrackStore();
  const { cells, weekId, loading, loadError } = useGridStore();
  // Past results come from the `boss_results` table (see bossStore), never from localStorage.
  const { results, status: historyStatus } = useBossStore();
  const openBossResultModal = useUIStore((s) => s.openBossResultModal);
  // The blow it is taking right now: a task done, or a whole day.
  const blow = useBossHits();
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
  const { boss, monster, doneCells, totalTarget, defeated } = useMemo(() => {
    const live = computeBossWeek(
      weekId,
      tracks,
      Object.values(cells).filter((c) => c.status === "done")
    );
    return {
      boss: getBossForWeek(weekId),
      monster: getMonsterForWeek(weekId),
      doneCells: live?.doneCells ?? 0,
      totalTarget: live?.totalTarget ?? 0,
      defeated: live?.tier === "victory",
    };
  }, [cells, tracks, weekId]);
  // HP is what is left of the week's target: it starts at the target and each done cell
  // takes one point (bonus cells past the target don't go below zero).
  const hp = Math.max(0, totalTarget - doneCells);

  // The live fight comes from the week's cells. While they load, or if they failed to,
  // `cells` is empty because it is unknown: an untouched boss would be a lie. The rest of
  // the card (which boss it is, the settled results) doesn't depend on them.
  const fightUnknown = isCurrentWeek && (loading || !!loadError);
  const currentDefeated = isCurrentWeek && !fightUnknown && defeated;

  const spriteState = isFutureWeek
    ? "hidden"
    : isPastWeek
      ? (pastTier?.sprite ?? "idle")
      : currentDefeated ? "defeated" : "idle";
  // Only the boss being fought feels it: this week's, with its fight known and not over.
  const fighting = isCurrentWeek && !fightUnknown && !currentDefeated;
  const hit = fighting ? blow.kind : null;

  return (
    // What goes in one line depends on the card's own width (`@container`), not the
    // screen's: in the header of a wide page it is narrower than on a tablet.
    <div className="@container">
    <div className="pixel-border-lavender flex items-center gap-3 px-1 sm:gap-4 sm:px-2">
      {/* The boss. Remounted when it falls, so the flash plays once, and at each blow, so
          each one is felt even if the one before hasn't finished. */}
      <span
        key={`${currentDefeated}/${hit ? blow.count : 0}`}
        className={`relative flex shrink-0 ${fightUnknown ? "opacity-50 grayscale" : ""} ${
          currentDefeated ? "pixel-flash" : ""
        }`}
      >
        <BossPortrait
          monster={monster}
          state={spriteState}
          hit={hit}
          strain={fighting ? bossStrain(hp, totalTarget) : 0}
        />
        {/* The point of HP a completed day takes, rising off it. */}
        {hit === "day" && (
          <span
            aria-hidden="true"
            data-boss-damage
            className="boss-damage font-pixel pointer-events-none absolute top-1 left-1/2 -ml-5 w-10 text-center text-xl leading-5 text-danger"
          >
            -1
          </span>
        )}
      </span>

      {/* Info. In a narrow card the history goes last, on its own line; with room it sits next to the name. */}
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
        <p
          className={`font-pixel text-base leading-5 text-text-primary break-words ${
            isCurrentWeek ? "col-span-2 @min-[26rem]:col-span-1" : ""
          }`}
        >
          {isPastWeek
            ? (pastTier?.cardLabel ?? boss.name)
            : currentDefeated ? "¡Derrotado!" : boss.name}
        </p>

        {isFutureWeek ? (
          <span className="pixel-box pixel-box-violet font-pixel px-2 py-1 text-base leading-5 text-text-secondary whitespace-nowrap">
            Próximo jefe
          </span>
        ) : isPastWeek ? (
          // Nothing in the second column without a result: the name takes the row.
          pastResult ? (
            <p className="font-pixel text-base leading-5 text-text-secondary tabular-nums">
              {pastResult.doneCells}/{pastResult.totalTarget}
              <span className="sr-only"> casillas completadas</span>
            </p>
          ) : (
            <span />
          )
        ) : history.length === 0 ? (
          // Nothing settled yet: the name takes the row.
          <span />
        ) : (
          /* Mini history (only on current week) */
          <div className="order-last col-span-2 flex items-center gap-2 @min-[26rem]:order-none @min-[26rem]:col-span-1">
            <span className="text-[11px] uppercase tracking-widest text-text-muted">Historial</span>
            {history.map((result) => {
              const tier = BOSS_TIER_DISPLAY[result.tier];
              const name = getBossForWeek(result.weekId).name;
              return (
                <span
                  key={result.weekId}
                  className="flex"
                  style={{ color: tier.color }}
                  title={`${name} — ${result.pct}%`}
                >
                  <PixelIcon name={tier.mark} />
                  <span className="sr-only">
                    {name}: {tier.cardLabel}, {result.pct}%
                  </span>
                </span>
              );
            })}
          </div>
        )}

        {/* Health, only for the current week. */}
        {isCurrentWeek && (
          <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="font-pixel text-base leading-5 text-text-primary whitespace-nowrap tabular-nums">
              <span aria-hidden="true" className="text-danger">HP </span>
              <span className="sr-only">Vida: </span>
              {fightUnknown ? "—" : hp}/{totalTarget}
              {!fightUnknown && (
                <span className="sr-only">
                  . {doneCells} de {totalTarget} casillas completadas
                </span>
              )}
            </p>
            {/* Without data the bar is an outline: an empty one would read as a boss without health. */}
            {fightUnknown ? (
              <span
                aria-hidden="true"
                className={`pixel-gem-empty block h-2 w-[152px] ${loadError ? "" : "animate-pulse"}`}
              />
            ) : (
              <>
                <PixelMeter value={hp} max={totalTarget} cap={152} className="@min-[30rem]:hidden" />
                <PixelMeter value={hp} max={totalTarget} cap={248} className="hidden @min-[30rem]:block" />
              </>
            )}
          </div>
        )}

        {isFutureWeek ? (
          <Narration>{boss.flavor}</Narration>
        ) : isPastWeek ? (
          pastResult ? (
            // The battle of a finished week can be opened again: its report lives there.
            <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <Narration color={pastTier?.color}>{pastResult.pct}% de daño infligido</Narration>
              <PixelButton size="sm" variant="quiet" onClick={() => openBossResultModal(pastResult)}>
                Ver batalla
              </PixelButton>
            </div>
          ) : (
            <Narration>{historyStatus === "loading" ? "Calculando el resultado…" : boss.flavor}</Narration>
          )
        ) : (
          <Narration>
            {loadError
              ? "Sin datos de esta semana"
              : currentDefeated ? "Has completado la semana" : boss.flavor}
          </Narration>
        )}
      </div>
    </div>
    </div>
  );
}
