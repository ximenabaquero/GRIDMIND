"use client";
import { useEffect, useId } from "react";
import { PixelButton } from "@/app/components/pixel/PixelButton";
import { PixelLoader } from "@/app/components/pixel/PixelLoader";
import type { BossResultData } from "@/app/lib/types";
import type { WeekReview } from "./reviewPayload";
import { askForWeekReview, hydrateWeekReviews, useWeekReviews } from "./weekReviewStore";

export const REVIEW_TITLE = "Informe del jefe";
export const REVIEW_BUTTON = "Pedir informe a Claude";
/** What pressing the button sends out of GridMind. */
export const REVIEW_PRIVACY =
  "Envía a Claude (Anthropic) los nombres de tus tracks y los números de la semana: días hechos, metas, rachas y, si lo usas, el resumen del gimnasio. No envía el texto de tus tareas.";
export const REVIEW_WAITING = "El jefe redacta su informe…";
export const REVIEW_SAVED_NOTE = "Informe de Claude · guardado en este dispositivo";

interface WeekReviewViewProps {
  /** The report of the week, once it exists. */
  review: WeekReview | null;
  /** Whether the saved reports were read: before that nothing is offered. */
  hydrated: boolean;
  /** This week's report is on its way. */
  asking: boolean;
  /** Another week's report is on its way: this one has to wait. */
  busyElsewhere: boolean;
  error: string | null;
  onAsk: () => void;
}

const LINES: { key: "good" | "slipped" | "next"; label: string }[] = [
  { key: "good", label: "Lo mejor" },
  { key: "slipped", label: "Lo que se cayó" },
  { key: "next", label: "Próxima semana" },
];

/** The report, or the button that asks for it, in each of its states. */
export function WeekReviewView({ review, hydrated, asking, busyElsewhere, error, onAsk }: WeekReviewViewProps) {
  const privacyId = useId();
  if (!hydrated) return null;

  if (review) {
    return (
      <section aria-label={REVIEW_TITLE} data-week-review="shown" className="pixel-border w-full px-2 py-2 text-left">
        <h3 className="font-pixel text-base leading-5 text-text-primary">{REVIEW_TITLE}</h3>
        {review.bossLine && (
          <p className="mt-1 text-sm leading-5 text-text-primary break-words">
            <span aria-hidden="true" className="text-accent">* </span>
            «{review.bossLine}»
          </p>
        )}
        <dl className="mt-2 flex flex-col gap-2">
          {LINES.map(({ key, label }) => (
            <div key={key}>
              <dt className="text-[11px] uppercase tracking-widest text-accent">{label}</dt>
              <dd className="text-sm leading-5 text-text-secondary break-words">{review[key]}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[11px] leading-4 text-text-muted">{REVIEW_SAVED_NOTE}</p>
      </section>
    );
  }

  return (
    <section aria-label={REVIEW_TITLE} data-week-review={asking ? "asking" : "offer"} className="flex w-full flex-col gap-2">
      <PixelButton
        onClick={onAsk}
        disabled={asking || busyElsewhere}
        aria-describedby={privacyId}
        wrap
        className="w-full disabled:cursor-wait"
      >
        {REVIEW_BUTTON}
      </PixelButton>
      <p aria-live="polite" className="min-h-4 text-xs leading-4 text-text-secondary">
        {asking && (
          <>
            <PixelLoader className="mr-2 align-middle text-accent" />
            {REVIEW_WAITING}
          </>
        )}
        {!asking && error && <span className="text-danger">{error}</span>}
      </p>
      <p id={privacyId} className="text-[11px] leading-4 text-text-muted">
        {REVIEW_PRIVACY}
      </p>
    </section>
  );
}

/** Under the result of a finished week: the boss's report by Claude. It is asked for only
 *  with the user's click, once per week, and then kept on this device. */
export function WeekReviewSection({ data }: { data: BossResultData }) {
  const { reviews, hydrated, asking, error } = useWeekReviews();
  const { weekId } = data;

  useEffect(() => {
    void hydrateWeekReviews();
  }, []);

  return (
    <WeekReviewView
      review={reviews[weekId] ?? null}
      hydrated={hydrated}
      asking={asking === weekId}
      busyElsewhere={asking !== null && asking !== weekId}
      error={error?.weekId === weekId ? error.message : null}
      onAsk={() => void askForWeekReview(data)}
    />
  );
}
