/** Outcome of the weekly boss fight. */
export type BossTier = "victory" | "wounded" | "defeat";

/** Minimum % of the week's target completed to defeat the boss. */
export const BOSS_VICTORY_PCT = 100;
/** Minimum % to leave the boss wounded; below it the week is a defeat. */
export const BOSS_WOUNDED_PCT = 70;

/** Canonical boss tier for a completion percentage (BossResultData.pct):
 *  ≥100 victory · ≥70 wounded · <70 defeat.
 *  Not used by the app yet: BossCard, BossResultModal and gridStore still inline the same
 *  thresholds. Moving them to this helper is a follow-up. */
export function getBossTier(pct: number): BossTier {
  if (pct >= BOSS_VICTORY_PCT) return "victory";
  if (pct >= BOSS_WOUNDED_PCT) return "wounded";
  return "defeat";
}
