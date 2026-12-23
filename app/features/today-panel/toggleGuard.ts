// A task that is checked leaves its list at once, and the next one takes its place under
// the pointer: the second click of a double click would check that one too.

/** How close two clicks are, in ms, for the second to be part of the same gesture. */
export const SAME_GESTURE_MS = 250;

let last = Number.NEGATIVE_INFINITY;

/** Whether a check or uncheck made at `at` (the timeStamp of its click) goes ahead: the one
 *  right after another doesn't. */
export function mayToggle(at: number): boolean {
  if (at - last < SAME_GESTURE_MS) return false;
  last = at;
  return true;
}
