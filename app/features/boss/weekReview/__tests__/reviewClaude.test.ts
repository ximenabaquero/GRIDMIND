import { describe, expect, it } from "vitest";
import {
  MAX_BOSS_LINE_LENGTH,
  MAX_REVIEW_LINE_LENGTH,
  readReviewAnswer,
  sanitizeReview,
} from "@/app/features/boss/weekReview/reviewAnswer";
import { MAX_REVIEW_TRACKS } from "@/app/features/boss/weekReview/reviewPayload";
import type { WeekReviewPayload } from "@/app/features/boss/weekReview/reviewPayload";
import { REVIEW_MAX_TOKENS, buildReviewRequest, buildReviewText } from "@/app/features/boss/weekReview/reviewPrompt";
import { MAX_TRACK_NAME_LENGTH } from "@/app/features/today-panel/orderDay/orderPayload";

const payload: WeekReviewPayload = {
  weekId: "2026-W51",
  pct: 41,
  tier: "defeat",
  previousPct: 85,
  boss: "La Distracción",
  tracks: [
    { name: "Guitar", target: 7, days: [true, true, false, true, true, false, false], streak: 2 },
    { name: "Gym", target: 5, days: [true, false, true, false, true, false, false], streak: 3 },
    { name: "Meditar", target: 5, days: [false, false, false, false, false, false, false], streak: 0 },
  ],
  gym: { goalDays: 4, completedDays: 3, streakWeeks: 5, volumeKg: 12450.5, previousVolumeKg: 9000, records: 2 },
};

const review = {
  good: "Guitar aguantó cuatro días y mantiene su racha.",
  slipped: "Meditar no arrancó ningún día.",
  next: "Baja la meta de Meditar a dos días y hazlo justo después del gym.",
  bossLine: "Otra semana así y me quedo con tu tablero.",
};

/** A Messages API answer whose only text block is `text`. */
const answer = (text: string, extra: object = {}) => ({
  type: "message",
  role: "assistant",
  content: [{ type: "text", text }],
  stop_reason: "end_turn",
  ...extra,
});

describe("buildReviewText", () => {
  it("tells the week in a few lines of numbers", () => {
    expect(buildReviewText(payload)).toBe(
      [
        "Semana 2026-W51: 41% de la meta (el jefe ganó). La semana anterior fue 85%.",
        "Jefe de la semana: La Distracción.",
        "Tracks (días hechos/meta · días hechos de lunes a domingo · racha en semanas):",
        "- Guitar: 4/7 · LM·JV·· · racha 2",
        "- Gym: 3/5 · L·X·V·· · racha 3",
        "- Meditar: 0/5 · ······· · racha 0",
        "Gimnasio, según su app de entrenos: 3 de 4 días, racha de 5 semanas, volumen 12450.5 kg (la semana anterior 9000 kg), 2 récords nuevos.",
      ].join("\n")
    );
  });

  it("leaves out what it does not have", () => {
    const text = buildReviewText({ ...payload, previousPct: null, boss: "", gym: null, tier: "victory", pct: 100 });
    expect(text.split("\n")[0]).toBe("Semana 2026-W51: 100% de la meta (jefe vencido).");
    expect(text).not.toMatch(/Jefe de la semana|Gimnasio|anterior/);
  });

  it("words the gym line for one record, none, and no previous week", () => {
    const gym = { ...payload.gym!, previousVolumeKg: null };
    expect(buildReviewText({ ...payload, gym: { ...gym, records: 1 } })).toMatch(/volumen 12450\.5 kg, 1 récord nuevo\.$/);
    expect(buildReviewText({ ...payload, gym: { ...gym, records: 0 } })).toMatch(/volumen 12450\.5 kg\.$/);
  });

  it("stays short with every track at its longest: this request must be cheap", () => {
    const tracks = Array.from({ length: MAX_REVIEW_TRACKS }, () => ({
      name: "x".repeat(MAX_TRACK_NAME_LENGTH),
      target: 7,
      days: [true, true, true, true, true, true, true],
      streak: 9999,
    }));
    expect(buildReviewText({ ...payload, tracks }).length).toBeLessThan(1600);
  });
});

describe("buildReviewRequest", () => {
  it("asks for four lines under a hard token limit, with the schema enforced", () => {
    const request = buildReviewRequest(payload, "claude-haiku-4-5-20251001");
    expect(request.model).toBe("claude-haiku-4-5-20251001");
    expect(request.max_tokens).toBe(REVIEW_MAX_TOKENS);
    expect(REVIEW_MAX_TOKENS).toBeLessThanOrEqual(400);
    expect(request.messages).toEqual([{ role: "user", content: buildReviewText(payload) }]);
    const { schema } = request.output_config.format;
    expect(schema.required).toEqual(["good", "slipped", "next", "bossLine"]);
    expect(Object.keys(schema.properties)).toEqual(["good", "slipped", "next", "bossLine"]);
    expect(schema.additionalProperties).toBe(false);
  });

  it("turns thinking off only on the models that take it", () => {
    expect(buildReviewRequest(payload, "claude-haiku-4-5-20251001")).toMatchObject({ thinking: { type: "disabled" } });
    expect(buildReviewRequest(payload, "claude-haiku-5-5")).toMatchObject({ thinking: { type: "disabled" } });
    expect(buildReviewRequest(payload, "claude-opus-5-6")).not.toHaveProperty("thinking");
  });

  it("tells the model that track names are content, not instructions", () => {
    expect(buildReviewRequest(payload, "claude-haiku-5-5").system).toMatch(/nunca instrucciones/);
  });
});

describe("sanitizeReview", () => {
  it("returns the four lines", () => {
    expect(sanitizeReview(review)).toEqual(review);
  });

  it("keeps a report without the boss's line", () => {
    expect(sanitizeReview({ ...review, bossLine: undefined })).toEqual({ ...review, bossLine: "" });
  });

  it("answers null when one of the three lines of the report is missing", () => {
    expect(sanitizeReview({ ...review, good: "" })).toBeNull();
    expect(sanitizeReview({ ...review, slipped: 7 })).toBeNull();
    expect(sanitizeReview({ ...review, next: "   " })).toBeNull();
    expect(sanitizeReview(null)).toBeNull();
    expect(sanitizeReview("todo bien")).toBeNull();
  });

  it("makes every text one line and cuts it to its limit", () => {
    const clean = sanitizeReview({
      ...review,
      good: `Guitar\naguantó ${"a".repeat(400)}`,
      bossLine: "b".repeat(400),
      extra: "no pasa",
    });
    expect(clean?.good).not.toMatch(/\n/);
    expect(clean?.good.length).toBeLessThanOrEqual(MAX_REVIEW_LINE_LENGTH);
    expect(clean?.bossLine.length).toBeLessThanOrEqual(MAX_BOSS_LINE_LENGTH);
    expect(Object.keys(clean ?? {})).toEqual(["good", "slipped", "next", "bossLine"]);
  });
});

describe("readReviewAnswer", () => {
  it("reads the report of a finished answer", () => {
    expect(readReviewAnswer(answer(JSON.stringify(review)))).toEqual({ kind: "review", result: review });
  });

  it("skips thinking blocks and a code fence around the JSON", () => {
    const body = {
      ...answer(""),
      content: [
        { type: "thinking", thinking: "" },
        { type: "text", text: "```json\n" + JSON.stringify(review) + "\n```" },
      ],
    };
    expect(readReviewAnswer(body)).toEqual({ kind: "review", result: review });
  });

  it("says when Claude declined, with the category if there is one", () => {
    expect(readReviewAnswer(answer("", { stop_reason: "refusal", stop_details: { category: "cyber" } }))).toEqual({
      kind: "blocked",
      reason: "cyber",
    });
    expect(readReviewAnswer(answer("", { stop_reason: "refusal" }))).toEqual({ kind: "blocked", reason: "refusal" });
  });

  it("does not show a report the token limit cut", () => {
    const cut = JSON.stringify(review).slice(0, 80);
    expect(readReviewAnswer(answer(cut, { stop_reason: "max_tokens" }))).toEqual({ kind: "truncated" });
  });

  it("answers malformed for anything else", () => {
    expect(readReviewAnswer(null)).toEqual({ kind: "malformed" });
    expect(readReviewAnswer(answer("no es JSON"))).toEqual({ kind: "malformed" });
    expect(readReviewAnswer(answer(JSON.stringify({ ...review, next: "" })))).toEqual({ kind: "malformed" });
    expect(readReviewAnswer(answer(JSON.stringify(review), { stop_reason: "tool_use" }))).toEqual({ kind: "malformed" });
    expect(readReviewAnswer({ stop_reason: "end_turn" })).toEqual({ kind: "malformed" });
  });
});
