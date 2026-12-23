import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  REVIEW_BUTTON,
  REVIEW_PRIVACY,
  REVIEW_SAVED_NOTE,
  REVIEW_TITLE,
  REVIEW_WAITING,
  WeekReviewView,
} from "@/app/features/boss/weekReview/WeekReviewSection";
import type { WeekReview } from "@/app/features/boss/weekReview/reviewPayload";

// Rendered to HTML without a browser: nothing is asked here.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

// The attribute itself, not the "disabled:" in the class names.
const DISABLED_BUTTON = /<button[^>]*\sdisabled=""/;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const review: WeekReview = { good: "Guitar 4 de 4.", slipped: "Lectura 2 de 4.", next: "Lee tras el desayuno.", bossLine: "Casi me alcanzas." };

const show = (over: Partial<Parameters<typeof WeekReviewView>[0]> = {}) =>
  renderToStaticMarkup(
    <WeekReviewView review={null} hydrated asking={false} busyElsewhere={false} error={null} onAsk={() => {}} {...over} />
  );

describe("WeekReviewView", () => {
  it("draws nothing until the saved reports were read", () => {
    expect(show({ hydrated: false })).toBe("");
  });

  it("offers the report with what it sends written under the button", () => {
    const html = show();
    expect(html).toContain('data-week-review="offer"');
    expect(text(html)).toContain(REVIEW_BUTTON);
    expect(text(html)).toContain(REVIEW_PRIVACY);
    expect(html).toMatch(/<button[^>]*aria-describedby="[^"]+"/);
    expect(html).not.toMatch(DISABLED_BUTTON);
  });

  it("says that the privacy sentence leaves the task text out", () => {
    expect(REVIEW_PRIVACY).toContain("No envía el texto de tus tareas");
    expect(REVIEW_PRIVACY).toContain("Claude (Anthropic)");
  });

  it("waits with the button off while the report is on its way", () => {
    const html = show({ asking: true });
    expect(html).toContain('data-week-review="asking"');
    expect(html).toMatch(DISABLED_BUTTON);
    expect(text(html)).toContain(REVIEW_WAITING);
  });

  it("keeps the button off while another week's report is on its way", () => {
    const html = show({ busyElsewhere: true });
    expect(html).toMatch(DISABLED_BUTTON);
    expect(text(html)).not.toContain(REVIEW_WAITING);
  });

  it("shows what went wrong and lets it be asked again", () => {
    const html = show({ error: "Claude no está disponible en este momento." });
    expect(text(html)).toContain("Claude no está disponible en este momento.");
    expect(html).not.toMatch(DISABLED_BUTTON);
  });

  it("shows the report instead of the button once it exists", () => {
    const html = show({ review });
    const words = text(html);
    expect(html).toContain('data-week-review="shown"');
    expect(words).toContain(REVIEW_TITLE);
    expect(words).toContain("«Casi me alcanzas.»");
    expect(words).toContain("Lo mejor Guitar 4 de 4.");
    expect(words).toContain("Lo que se cayó Lectura 2 de 4.");
    expect(words).toContain("Próxima semana Lee tras el desayuno.");
    expect(words).toContain(REVIEW_SAVED_NOTE);
    expect(html).not.toContain("<button");
  });

  it("leaves the boss's line out when there is none", () => {
    expect(text(show({ review: { ...review, bossLine: "" } }))).not.toContain("«");
  });
});
