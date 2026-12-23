import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import type { BossHitKind } from "@/app/store/bossHitStore";
import { MonsterSprite, type MonsterId } from "./MonsterSprite";

/** idle: alive, floating. defeated: beaten, grey and upside down. wounded: faded, with a
 *  mark. escaped: it got away, turned and half gone. hidden: still to come, in the dark. */
export type BossPortraitState = "idle" | "defeated" | "wounded" | "escaped" | "hidden";

const STATE_CLASS: Record<BossPortraitState, string> = {
  idle: "pixel-bob",
  defeated: "-scale-y-100 grayscale brightness-[0.6]",
  wounded: "saturate-[0.45]",
  escaped: "-scale-x-100 opacity-50",
  hidden: "pixel-bob grayscale brightness-[0.35]",
};

interface BossPortraitProps {
  /** Which creature it is (getMonsterForWeek). */
  monster: MonsterId;
  state?: BossPortraitState;
  /** Side in px: 64 in the card, 128 in the result modal. */
  size?: number;
  /** The blow it is taking right now, while alive: it flinches, harder for a whole day. */
  hit?: BossHitKind | null;
  /** How badly the fight goes for it, while alive: from 1 it sweats, at 2 it also shakes. */
  strain?: 0 | 1 | 2;
  className?: string;
}

/** The weekly boss: each one its own creature, with a state on top. Alive, it floats in two
 *  frames and blinks (not under prefers-reduced-motion). Decorative: its name is in the text. */
export function BossPortrait({ monster, state = "idle", size = 64, hit = null, strain = 0, className = "" }: BossPortraitProps) {
  const alive = state === "idle";
  const blow = alive ? hit : null;
  // A blow replaces the floating; a boss about to fall shakes instead of floating.
  const motion = blow ? (blow === "day" ? "boss-hit-hard" : "boss-hit") : alive && strain === 2 ? "boss-tremble" : STATE_CLASS[state];
  return (
    <span
      aria-hidden="true"
      data-boss-state={state}
      data-boss-hit={blow ?? undefined}
      className={`relative inline-flex shrink-0 ${className}`}
    >
      <span className={`flex ${motion}`}>
        <MonsterSprite
          monster={monster}
          size={size}
          face={blow || state === "defeated" || state === "wounded" ? "hurt" : "idle"}
          blinks={alive && !blow}
          sweats={alive && strain > 0}
        />
      </span>
      {state === "wounded" && (
        <span className="absolute right-0 bottom-0 flex size-5 items-center justify-center bg-danger text-black">
          <PixelIcon name="bang" />
        </span>
      )}
    </span>
  );
}
