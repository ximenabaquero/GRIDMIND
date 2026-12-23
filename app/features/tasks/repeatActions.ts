import type { Cell, RepeatRule, Track } from "@/app/lib/types";
import { changeRule, newRule, weekDateKeys } from "@/app/lib/repeats";
import { getTodayLocal } from "@/app/lib/today";
import { useTrackStore } from "@/app/store/trackStore";
import { toast } from "@/app/store/toastStore";

// What the user can do with the tasks "en bucle" of a track. Each one shows at once and
// resolves to whether it was saved; a failure is undone and told with a toast. The days
// follow by themselves: app/store/repeatSync.ts plans them again when the rules change.

export const REPEAT_SAVE_ERROR = "No se pudo guardar la tarea en bucle. Revisa tu conexión e inténtalo de nuevo.";

/** What the form of a rule asks for. */
export interface RepeatDraft {
  text: string;
  days: number[];
}

async function saved(trackId: string, change: (rules: readonly RepeatRule[]) => readonly RepeatRule[]): Promise<boolean> {
  try {
    await useTrackStore.getState().editRepeats(trackId, change);
    return true;
  } catch (err) {
    console.error(`[repeatActions] Failed to save the repeated tasks of ${trackId}:`, err);
    toast.error(REPEAT_SAVE_ERROR);
    return false;
  }
}

/** Puts a task "en bucle". It starts today: the days that have passed get nothing.
 *  `from`: the day of the task it was made from. That task stays as it is and stands for
 *  the one of its day, which the rule then skips; made from a day to come, the rule
 *  starts that day. */
export function startRepeat(track: Track, draft: RepeatDraft, from?: Pick<Cell, "weekId" | "dayIndex">): Promise<boolean> {
  const todayKey = getTodayLocal().dateKey;
  const fromKey = from ? weekDateKeys(from.weekId)[from.dayIndex] : todayKey;
  const rule = newRule(draft.text, draft.days, fromKey > todayKey ? fromKey : todayKey);
  if (from && fromKey >= rule.start && rule.days.includes(from.dayIndex)) rule.skips = [fromKey];
  return saved(track.id, (rules) => [...rules, rule]);
}

/** Another text or other days for a rule. From today on, the tasks not done yet follow. */
export function changeRepeat(trackId: string, ruleId: string, draft: RepeatDraft): Promise<boolean> {
  const todayKey = getTodayLocal().dateKey;
  return saved(trackId, (rules) => {
    const rule = rules.find((r) => r.id === ruleId);
    if (!rule) return rules;
    const next = changeRule(rule, draft, todayKey);
    return next === rule ? rules : rules.map((r) => (r === rule ? next : r));
  });
}

/** Stops a rule: its tasks not done yet go, from today on. The done ones, and the ones
 *  left pending in days that have passed, stay where they are. */
export function stopRepeat(trackId: string, ruleId: string): Promise<boolean> {
  return saved(trackId, (rules) => (rules.some((r) => r.id === ruleId) ? rules.filter((r) => r.id !== ruleId) : rules));
}
