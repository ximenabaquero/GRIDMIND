import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SavedOrder } from "@/app/features/today-panel/orderList";
import { useOrderMemory } from "@/app/features/today-panel/orderMemory";
import { ALL_DONE_LINE, FootDialog, LOCAL_LINE, PanelDialog, footLine } from "@/app/features/today-panel/PanelDialog";

// Rendered to HTML without a browser: nothing is saved here.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const TODAY = "2026-12-19";
const savedOn = (todayKey: string, tip?: string): SavedOrder => ({
  todayKey,
  sent: [],
  result: { ordered: [], ...(tip === undefined ? {} : { tip }) },
  capped: false,
});

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

afterEach(() => {
  useOrderMemory.setState({ saved: null, view: null, asking: false, error: null });
  vi.unstubAllGlobals();
});

describe("footLine", () => {
  it("without an order it is the app's own line, not Claude's", () => {
    expect(footLine(null, TODAY, false)).toEqual({ text: LOCAL_LINE, byClaude: false });
  });

  it("with everything checked the app's line says so", () => {
    expect(footLine(null, TODAY, true)).toEqual({ text: ALL_DONE_LINE, byClaude: false });
  });

  it("the tip saved with today's order is Claude's", () => {
    expect(footLine(savedOn(TODAY, " Empieza por lo corto. "), TODAY, false)).toEqual({
      text: "Empieza por lo corto.",
      byClaude: true,
    });
  });

  it("a tip of another day is not shown", () => {
    expect(footLine(savedOn("2026-12-18", "Empieza por lo corto."), TODAY, false)).toEqual({
      text: LOCAL_LINE,
      byClaude: false,
    });
  });

  it("an order without a tip, or with an empty one, leaves the app's line", () => {
    expect(footLine(savedOn(TODAY), TODAY, false).byClaude).toBe(false);
    expect(footLine(savedOn(TODAY, "   "), TODAY, false)).toEqual({ text: LOCAL_LINE, byClaude: false });
  });
});

describe("the dialog box", () => {
  it("shows the app's line without naming Claude", () => {
    const html = renderToStaticMarkup(<FootDialog line={footLine(null, TODAY, false)} />);
    expect(text(html)).toBe(`* ${LOCAL_LINE}`);
    expect(html).toContain('data-panel-dialog="local"');
    expect(html).not.toContain("data-order-tip");
    expect(html).not.toContain("Claude");
  });

  it("shows today's saved tip as Claude's", () => {
    const html = renderToStaticMarkup(<FootDialog line={footLine(savedOn(TODAY, "Empieza por lo corto."), TODAY, false)} />);
    expect(text(html)).toBe("Claude dice: * Empieza por lo corto.");
    expect(html).toContain('data-panel-dialog="claude"');
    expect(html).toContain("data-order-tip");
  });

  it("in the panel it reads the order kept in memory and asks for nothing", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    useOrderMemory.setState({ saved: savedOn(TODAY, "Empieza por lo corto.") });
    expect(renderToStaticMarkup(<PanelDialog todayKey={TODAY} allDone={false} />)).toContain("data-panel-dialog");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
