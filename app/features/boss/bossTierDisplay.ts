import type { BossTier } from "@/app/lib/types";

export interface BossTierDisplay {
  /** Accent color of the tier. */
  color: string;
  /** Mark in BossCard's mini history. */
  icon: string;
  /** The boss after the fight. */
  emoji: string;
  /** BossCard, past week. */
  cardLabel: string;
  /** BossResultModal title and button. */
  modalTitle: string;
  modalButton: string;
}

/** How each tier looks in BossCard and BossResultModal. Which tier a week gets is decided
 *  by getBossTier (app/lib/bossTiers.ts), the only place with the thresholds. */
export const BOSS_TIER_DISPLAY: Record<BossTier, BossTierDisplay> = {
  victory: {
    color: "#10B981",
    icon: "✓",
    emoji: "💀",
    cardLabel: "Derrotado",
    modalTitle: "¡Jefe derrotado!",
    modalButton: "¡Genial! 🎉",
  },
  wounded: {
    color: "#F59E0B",
    icon: "~",
    emoji: "🩸",
    cardLabel: "Herido",
    modalTitle: "¡Jefe herido!",
    modalButton: "La próxima lo derroto 💪",
  },
  defeat: {
    color: "#EF4444",
    icon: "✗",
    emoji: "😈",
    cardLabel: "Escapó",
    modalTitle: "¡Derrota!",
    modalButton: "Entendido 💪",
  },
};
