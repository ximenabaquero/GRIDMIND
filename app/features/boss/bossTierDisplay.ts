import type { BossTier } from "@/app/lib/types";
import type { PixelIconName } from "@/app/components/pixel/PixelIcon";
import type { BossPortraitState } from "./BossPortrait";

export interface BossTierDisplay {
  /** Accent color of the tier (text on black: all three pass 4.5:1). */
  color: string;
  /** Mark in BossCard's mini history. */
  mark: PixelIconName;
  /** The boss after the fight. */
  sprite: BossPortraitState;
  /** BossCard, past week. */
  cardLabel: string;
  /** BossResultModal title and button. No emoji in the button: controls draw pixel icons. */
  modalTitle: string;
  modalButton: string;
}

/** How each tier looks in BossCard and BossResultModal. Which tier a week gets is decided
 *  by getBossTier (app/lib/bossTiers.ts), the only place with the thresholds. */
export const BOSS_TIER_DISPLAY: Record<BossTier, BossTierDisplay> = {
  victory: {
    color: "#A78BFA",
    mark: "check",
    sprite: "defeated",
    cardLabel: "Derrotado",
    modalTitle: "¡Jefe derrotado!",
    modalButton: "¡Genial!",
  },
  wounded: {
    color: "#C4B5FD",
    mark: "tilde",
    sprite: "wounded",
    cardLabel: "Herido",
    modalTitle: "¡Jefe herido!",
    modalButton: "La próxima lo derroto",
  },
  defeat: {
    color: "#F43F5E",
    mark: "close",
    sprite: "escaped",
    cardLabel: "Escapó",
    modalTitle: "¡Derrota!",
    modalButton: "Entendido",
  },
};
