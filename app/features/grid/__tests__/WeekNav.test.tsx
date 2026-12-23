import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeekNav } from "@/app/features/grid/WeekNav";

type Props = Parameters<typeof WeekNav>[0];
const show = (changes: Partial<Props> = {}) =>
  renderToStaticMarkup(<WeekNav weekId="2026-W51" onPrev={() => {}} onNext={() => {}} onToday={() => {}} {...changes} />);

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

beforeEach(() => {
  // Saturday 19 December 2026, 11:00 here: the week of Monday 14 is "this week".
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 19, 11, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WeekNav", () => {
  it("names the week shown and offers the ones around it", () => {
    const html = show();
    expect(text(html)).toMatch(/14.20 dic/i);
    expect(html).toContain('aria-label="Semana anterior"');
    expect(html).toContain('aria-label="Semana siguiente"');
    expect(text(html)).toContain("Esta semana");
  });

  it("offers the way back from another week", () => {
    const html = show({ weekId: "2026-W50" });
    expect(text(html)).not.toContain("Esta semana");
    expect(html).toMatch(/<button[^>]*>Hoy<\/button>/);
  });

  it("has the seven days of the week over the cells", () => {
    expect(text(show())).toMatch(/lun 14 mar 15 mi[ée] 16 jue 17 vie 18 s[áa]b 19 dom 20/i);
  });

  it("opens its row with what leads it, then the dates, the extra controls and the week selector", () => {
    const html = show({ lead: <span data-lead="">Vista</span>, actions: <span data-actions="">Reordenar</span> });
    const at = (piece: string) => html.indexOf(piece);
    expect(at("data-lead")).toBeGreaterThan(-1);
    expect(at("data-lead")).toBeLessThan(at("<h2"));
    expect(at("<h2")).toBeLessThan(at("data-actions"));
    expect(at("data-actions")).toBeLessThan(at('aria-label="Semana anterior"'));
  });

  it("is the same row without a lead", () => {
    const html = show();
    expect(html).not.toContain("data-lead");
    expect(html.indexOf("<h2")).toBeLessThan(html.indexOf('aria-label="Semana anterior"'));
  });
});
