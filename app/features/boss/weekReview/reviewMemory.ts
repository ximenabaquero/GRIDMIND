import { isRecord } from "@/app/features/scanner/scanPayload";
import { sanitizeReview } from "./reviewAnswer";
import type { WeekReview } from "./reviewPayload";

// A report is billed by the request and a finished week does not change, so a report that
// arrived is kept on this device and never asked for twice. It holds no task text: four
// short lines about a week. Kept per user, because a browser can be shared.

export const REVIEWS_KEY = "gridmind-week-reviews-v1";
/** Reports kept per user: the newest weeks. */
export const MAX_SAVED_REVIEWS = 12;

const WEEK_ID = /^\d{4}-W\d{2}$/;

type Store = Pick<Storage, "getItem" | "setItem">;
/** Reports by week id. */
export type SavedReviews = Record<string, WeekReview>;

function readAll(storage: Store): Record<string, SavedReviews> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(storage.getItem(REVIEWS_KEY) ?? "null");
  } catch {
    return {}; // unreadable or blocked storage: as if nothing had been saved
  }
  if (!isRecord(parsed)) return {};
  const all: Record<string, SavedReviews> = {};
  for (const [userId, weeks] of Object.entries(parsed)) {
    if (!isRecord(weeks)) continue;
    const reviews: SavedReviews = {};
    for (const [weekId, raw] of Object.entries(weeks)) {
      const review = WEEK_ID.test(weekId) ? sanitizeReview(raw) : null;
      if (review) reviews[weekId] = review;
    }
    all[userId] = reviews;
  }
  return all;
}

/** The reports saved on this device for `userId`, by week. What is stored is read as
 *  carefully as an answer from outside. */
export function readSavedReviews(storage: Store, userId: string): SavedReviews {
  return readAll(storage)[userId] ?? {};
}

/** Saves the report of a week, keeping the newest MAX_SAVED_REVIEWS weeks of that user.
 *  Returns whether it could be written (storage may be full or blocked). */
export function saveReview(storage: Store, userId: string, weekId: string, review: WeekReview): boolean {
  const all = readAll(storage);
  const mine = { ...all[userId], [weekId]: review };
  // ISO week ids sort as strings, across years too.
  const kept = Object.keys(mine).sort().slice(-MAX_SAVED_REVIEWS);
  all[userId] = Object.fromEntries(kept.map((id) => [id, mine[id]]));
  try {
    storage.setItem(REVIEWS_KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}
