import { isRecord } from "@/app/features/scanner/scanPayload";
import { cleanLine } from "@/app/features/today-panel/orderDay/orderPayload";
import type { WeekReview } from "./reviewPayload";

// Reading a report that came from outside: the model's answer on the server, and the
// server's answer in the browser. Neither is trusted.

export const MAX_REVIEW_LINE_LENGTH = 200;
export const MAX_REVIEW_NEXT_LENGTH = 280;
export const MAX_BOSS_LINE_LENGTH = 120;

function line(value: unknown, max: number): string {
  return typeof value === "string" ? cleanLine(value, max) : "";
}

/** The report in `raw`, checked: one-line texts, cut to their limits. Null when any of
 *  the three lines of the report is missing; the boss's line may be empty. */
export function sanitizeReview(raw: unknown): WeekReview | null {
  if (!isRecord(raw)) return null;
  const review: WeekReview = {
    good: line(raw.good, MAX_REVIEW_LINE_LENGTH),
    slipped: line(raw.slipped, MAX_REVIEW_LINE_LENGTH),
    next: line(raw.next, MAX_REVIEW_NEXT_LENGTH),
    bossLine: line(raw.bossLine, MAX_BOSS_LINE_LENGTH),
  };
  return review.good && review.slipped && review.next ? review : null;
}

/** What came out of an answer of the Messages API. */
export type ReviewAnswer =
  | { kind: "review"; result: WeekReview }
  /** Claude declined. `reason` is the category, if it gave one. */
  | { kind: "blocked"; reason: string }
  /** The token limit cut it: a report with a missing line is not shown. */
  | { kind: "truncated" }
  | { kind: "malformed" };

/** Reads the JSON body of a Messages API answer to buildReviewRequest(). */
export function readReviewAnswer(body: unknown): ReviewAnswer {
  if (!isRecord(body)) return { kind: "malformed" };
  if (body.stop_reason === "refusal") {
    const category = isRecord(body.stop_details) ? body.stop_details.category : undefined;
    return { kind: "blocked", reason: typeof category === "string" ? category : "refusal" };
  }
  if (body.stop_reason === "max_tokens") return { kind: "truncated" };
  // With any other reason the text may not follow the schema.
  if (body.stop_reason !== "end_turn") return { kind: "malformed" };

  // The answer may begin with "thinking" blocks.
  const blocks: unknown[] = Array.isArray(body.content) ? body.content : [];
  const text = blocks
    .map((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : ""))
    .join("")
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, "");

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: "malformed" };
  }
  const result = sanitizeReview(parsed);
  return result ? { kind: "review", result } : { kind: "malformed" };
}
