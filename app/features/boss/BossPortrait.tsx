import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelTile } from "@/app/components/pixel/PixelTile";
import type { BossLook } from "./bosses";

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

/** What is left of each boss's own look on the shared portrait: its tint, and red for the
 *  fierce ones. Only while it is alive: a beaten boss is grey. */
function lookFilter(look: BossLook): string | undefined {
  if (look.fierce) return "hue-rotate(70deg)";
  if (look.tint === "deep") return "brightness(0.8)";
  if (look.tint === "bright") return "brightness(1.15)";
  return undefined;
}

interface BossPortraitProps {
  look: BossLook;
  state?: BossPortraitState;
  /** Side in px: 64 in the card, 128 in the result modal. */
  size?: number;
  className?: string;
}

/** The weekly boss: the ghost tile for all of them, told apart by `look` and by its state.
 *  Alive, it floats in two frames (not under prefers-reduced-motion). Decorative: its name
 *  is in the text. */
export function BossPortrait({ look, state = "idle", size = 64, className = "" }: BossPortraitProps) {
  return (
    <span aria-hidden="true" data-boss-state={state} className={`relative inline-flex shrink-0 ${className}`}>
      <span className={`flex ${STATE_CLASS[state]}`} style={state === "idle" ? { filter: lookFilter(look) } : undefined}>
        <PixelTile name="ghost" size={size} />
      </span>
      {state === "wounded" && (
        <span className="absolute right-0 bottom-0 flex size-5 items-center justify-center bg-danger text-black">
          <PixelIcon name="bang" />
        </span>
      )}
    </span>
  );
}
