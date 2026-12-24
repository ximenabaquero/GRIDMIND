"use client";
import { MotionConfig, motion, steps } from "framer-motion";
import { useUIStore } from "@/app/store/uiStore";
import type { BossResultData } from "@/app/lib/types";
import { getWeekDates } from "@/app/lib/types";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelMeter } from "@/app/components/pixel/PixelMeter";
import { getBossForWeek, getMonsterForWeek } from "./bosses";
import { BOSS_TIER_DISPLAY } from "./bossTierDisplay";
import { BossPortrait } from "./BossPortrait";
import { WeekReviewSection } from "./weekReview/WeekReviewSection";

const PARTICLES = Array.from({ length: 8 }, (_, i) => i);

/** Everything moves in hard frames. */
const RETRO = steps(4);

/** "Semana del 14 al 20 de diciembre". getWeekDates gives UTC-midnight dates: read them in UTC. */
function formatWeekRange(weekId: string): string {
  const dates = getWeekDates(weekId);
  const first = dates[0];
  const last = dates[6];
  const month = (d: Date) => d.toLocaleDateString("es", { month: "long", timeZone: "UTC" });
  return first.getUTCMonth() === last.getUTCMonth()
    ? `Semana del ${first.getUTCDate()} al ${last.getUTCDate()} de ${month(last)}`
    : `Semana del ${first.getUTCDate()} de ${month(first)} al ${last.getUTCDate()} de ${month(last)}`;
}

interface Props {
  data: BossResultData;
}

export function BossResultModal({ data }: Props) {
  const { closeModal } = useUIStore();
  const { weekId, pct, doneCells, totalTarget } = data;
  const boss = getBossForWeek(weekId);
  const tier = BOSS_TIER_DISPLAY[data.tier];
  const isVictory = data.tier === "victory";
  const isWounded = data.tier === "wounded";

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col items-center gap-4 py-2 text-center">
        {/* The boss after the fight, with a burst of stars on a victory */}
        <div className="relative">
          {isVictory && (
            <>
              {PARTICLES.map((i) => (
                <motion.div
                  key={i}
                  aria-hidden="true"
                  className="absolute pointer-events-none text-accent-soft"
                  initial={{ opacity: 1, x: 0, y: 0 }}
                  animate={{
                    opacity: 0,
                    x: Math.round(Math.cos((i / PARTICLES.length) * Math.PI * 2) * 64),
                    y: Math.round(Math.sin((i / PARTICLES.length) * Math.PI * 2) * 64),
                  }}
                  transition={{ duration: 0.8, delay: 0.2 + i * 0.05, ease: RETRO }}
                  style={{ top: "50%", left: "50%", marginTop: -7, marginLeft: -7 }}
                >
                  <PixelIcon name="sparkle" />
                </motion.div>
              ))}
            </>
          )}
          <div className="pixel-flash">
            <BossPortrait monster={getMonsterForWeek(weekId)} state={tier.sprite} size={128} />
          </div>
        </div>

        {/* Title */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25, duration: 0.12, ease: RETRO }}
        >
          <p className="font-pixel text-2xl leading-7" style={{ color: tier.color }}>
            {tier.modalTitle}
          </p>
          <p className="text-[11px] uppercase tracking-widest text-text-muted mt-2">
            {formatWeekRange(weekId)}
          </p>
          <p className="text-sm text-text-secondary mt-1">
            {isVictory
              ? <>Venciste a <span className="text-text-primary font-bold">{boss.name}</span></>
              : isWounded
              ? <><span className="text-text-primary font-bold">{boss.name}</span> escapó malherido</>
              : <><span className="text-text-primary font-bold">{boss.name}</span> sobrevivió esta semana</>
            }
          </p>
        </motion.div>

        {/* Stats bar */}
        <motion.div
          className="pixel-box pixel-box-panel w-full p-3"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35, duration: 0.12, ease: RETRO }}
        >
          <div className="flex items-center justify-between gap-2 text-xs text-text-secondary mb-2">
            <span>Daño infligido</span>
            <span className="font-pixel text-base leading-5 tabular-nums text-text-primary">
              {doneCells}/{totalTarget} ({pct}%)
            </span>
          </div>
          <PixelMeter
            value={Math.min(doneCells, totalTarget)}
            max={totalTarget}
            tone={data.tier === "defeat" ? "danger" : "accent"}
            cap={248}
            className="mx-auto"
          />
        </motion.div>

        {/* The boss's report by Claude: asked for with a click, once per week */}
        <motion.div
          className="w-full"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.45, duration: 0.12, ease: RETRO }}
        >
          <WeekReviewSection data={data} />
        </motion.div>

        {/* Message */}
        <motion.p
          className="text-xs text-text-secondary"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5, duration: 0.12, ease: RETRO }}
        >
          <span aria-hidden="true" className="text-accent">* </span>
          {isVictory
            ? "¡Semana completada! La revancha llega la próxima semana."
            : "La revancha es la próxima semana. ¡Tú puedes!"}
        </motion.p>

        {/* Close button */}
        <PixelButton onClick={closeModal} variant={isVictory ? "primary" : "secondary"} wrap className="w-full">
          {tier.modalButton}
          {isVictory && <PixelIcon name="star" className="ml-2 inline-block align-[-2px]" />}
        </PixelButton>
      </div>
    </MotionConfig>
  );
}
