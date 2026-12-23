import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GymWeekSummary } from "@/app/lib/gymSummary";
import { GYM_NO_DATA, GYM_READ_ERROR, GymCardView } from "@/app/features/gym/GymCard";
import type { GymStatus } from "@/app/store/gymStore";

// Rendered to HTML without a browser: nothing is read here.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const week = (weekKey: string, over: Partial<GymWeekSummary> = {}): GymWeekSummary => ({
  weekKey,
  goalDays: 4,
  completedDates: [],
  startedDates: [],
  volumeKg: 0,
  volumeEstimated: false,
  streakWeeks: 0,
  records: [],
  lastCompletedAt: null,
  updatedAt: null,
  ...over,
});

// Saturday 19 December 2026: the week of Monday 14.
const TODAY = { weekId: "2026-W51", dateKey: "2026-12-19" };

const show = ({ weeks = [], status = "ready", expected = false }: { weeks?: GymWeekSummary[]; status?: GymStatus; expected?: boolean }) =>
  renderToStaticMarkup(<GymCardView weeks={weeks} status={status} expected={expected} today={TODAY} onRetry={() => {}} />);

beforeEach(() => {
  // 11:00 here on that Saturday: what "hoy" means for the freshness line.
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 19, 11, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GymCard without data", () => {
  it("draws nothing when the gym is not connected", () => {
    expect(show({ status: "absent" })).toBe("");
  });

  it("draws nothing while it loads if no data is expected", () => {
    expect(show({ status: "loading" })).toBe("");
    expect(show({ status: "idle" })).toBe("");
  });

  it("holds its place while it loads where the gym had data before", () => {
    const html = show({ status: "loading", expected: true });
    expect(html).toContain('data-gym-card="loading"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("stays out of the way when the first read fails and no data is expected", () => {
    expect(show({ status: "error" })).toBe("");
  });

  it("says so, with a retry, when the read fails where the gym had data before", () => {
    const html = show({ status: "error", expected: true });
    expect(html).toContain('data-gym-card="error"');
    expect(text(html)).toContain(GYM_READ_ERROR);
    expect(text(html)).toContain("Reintentar");
  });

  it("tells how to sync when the table is there and no row has arrived", () => {
    const html = show({ status: "ready", weeks: [] });
    expect(html).toContain('data-gym-card="empty"');
    expect(text(html)).toContain(GYM_NO_DATA);
  });

  it("is only a note then, named, without the frame of the card", () => {
    const html = show({ status: "ready", weeks: [] });
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Gimnasio"');
    expect(text(html)).toMatch(/^Gimnasio\. /);
    expect(html).not.toContain("pixel-border");
    expect(html).not.toContain("<h2");
  });
});

describe("GymCard with this week's row", () => {
  const html = () =>
    show({
      weeks: [
        week("2026-12-07", { completedDates: ["2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11"], volumeKg: 15200, streakWeeks: 4 }),
        week("2026-12-14", {
          completedDates: ["2026-12-14", "2026-12-16", "2026-12-17"],
          startedDates: ["2026-12-18"],
          volumeKg: 12450,
          volumeEstimated: true,
          streakWeeks: 4,
          records: [
            { name: "Press banca", weightKg: 60, previousKg: 57.5 },
            { name: "Remo", weightKg: 40, previousKg: null },
          ],
          updatedAt: new Date(2026, 11, 19, 10, 32).toISOString(),
        }),
      ],
    });

  it("is a labelled group", () => {
    expect(html()).toContain('role="group"');
    expect(html()).toContain('aria-label="Gimnasio"');
    expect(html()).toContain('data-gym-card="ready"');
  });

  it("is a framed card, laid out by its own width", () => {
    expect(html()).toMatch(/^<div class="@container"><div role="group"[^>]*class="pixel-border-lavender /);
  });

  it("shows the days against the goal and the streak", () => {
    const words = text(html());
    expect(words).toContain("Días entrenados esta semana: 3/4");
    expect(words).toContain("Racha: 4 sem semanas cumpliendo la meta");
    expect(words).not.toContain("¡Meta!");
  });

  it("names each day of the week for a screen reader", () => {
    const words = text(html());
    expect(words).toContain("lunes: entreno completado");
    expect(words).toContain("martes: sin entreno");
    expect(words).toContain("viernes: entreno empezado, sin terminar");
    expect(words).toContain("sábado (hoy): sin entreno");
    expect(words).toContain("domingo: aún no llega");
  });

  it("shows the volume, marked as approximate, next to last week's", () => {
    const words = text(html());
    expect(words).toContain("Volumen: ≈ 12.450 kg (aproximado) · semana pasada: 15.200 kg");
  });

  it("shows the heaviest record and how many more there are", () => {
    expect(text(html())).toContain("Récord: Press banca 60 kg (antes 57,5 kg) y 1 más");
  });

  it("says how fresh the data is", () => {
    expect(text(html())).toContain("Datos del gym tracker , actualizado hoy, 10:32");
  });
});

describe("GymCard in other weeks", () => {
  it("celebrates a goal that is met", () => {
    const html = show({
      weeks: [week("2026-12-14", { goalDays: 2, completedDates: ["2026-12-14", "2026-12-16"], volumeKg: 900, streakWeeks: 1 })],
    });
    expect(text(html)).toContain("2/2 ¡Meta!");
    expect(text(html)).toContain("Racha: 1 sem semana cumpliendo la meta");
  });

  it("with nothing this week, says so and names the last workout", () => {
    const html = show({
      weeks: [week("2026-12-07", { completedDates: ["2026-12-08", "2026-12-10"], volumeKg: 5000, streakWeeks: 0 })],
    });
    const words = text(html);
    expect(words).toContain("Días entrenados esta semana: 0/4");
    expect(words).toContain("Aún no entrenas esta semana. Último entreno: jue 10 dic.");
    expect(words).not.toContain("Racha");
    expect(words).not.toContain("Récord");
  });

  it("leaves the freshness out when the gym tracker gave no date", () => {
    const html = show({ weeks: [week("2026-12-14", { completedDates: ["2026-12-14"], volumeKg: 100 })] });
    expect(text(html)).toContain("Datos del gym tracker");
    expect(text(html)).not.toContain("actualizado");
  });
});
