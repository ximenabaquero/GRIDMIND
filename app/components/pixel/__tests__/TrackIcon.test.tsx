import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import type { TrackConfig } from "@/app/lib/types";

// A real PNG of 64 × 64, the only size the app saves.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAZUlEQVR42u3QQREAAAQAMBHFEVErcjh7rMCisuezECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAu5b6obyWcim/tMAAAAASUVORK5CYII=";
const config: TrackConfig = {
  kind: "task-based",
  reflectionLevel: "none",
  reflectionFields: { hasNotes: false, hasRating: false, hasMetric: false },
};

describe("TrackIcon with the user's own picture", () => {
  it("draws the picture inside the frame of a tile, and keeps the emoji for screen readers", () => {
    const html = renderToStaticMarkup(<TrackIcon emoji="🎯" image={PNG} />);
    expect(html).toContain(`src="${PNG}"`);
    expect(html).toContain('width="28"');
    expect(html).toContain("pixel-box");
    expect(html).toContain('<span class="sr-only">🎯</span>');
  });

  it("draws it as tall as a line's drawing inside text", () => {
    const html = renderToStaticMarkup(<TrackIcon emoji="🎯" image={PNG} size={16} />);
    expect(html).toContain(`src="${PNG}"`);
    expect(html).toContain('width="16"');
    expect(html).not.toContain("pixel-box");
  });

  it("takes the picture and the emoji from a track", () => {
    const html = renderToStaticMarkup(<TrackIcon track={{ icon: "📖", config: { ...config, image: PNG } }} />);
    expect(html).toContain(`src="${PNG}"`);
    expect(html).toContain('<span class="sr-only">📖</span>');
  });

  it("draws the emoji when the track has no picture", () => {
    const html = renderToStaticMarkup(<TrackIcon track={{ icon: "📖", config }} />);
    expect(html).not.toContain('src="data:');
    expect(html).toContain("/sprites/book-64.png");
  });

  it("never draws something that isn't a picture the app saved", () => {
    const html = renderToStaticMarkup(<TrackIcon emoji="🎯" image="https://example.com/logo.png" />);
    expect(html).not.toContain("example.com");
    expect(html).toContain("🎯");
  });

  it("draws the emoji of a track whose picture isn't one the app saved", () => {
    const not = ["https://example.com/logo.png", "data:image/png;base64,AAAA", `${PNG}${"A".repeat(40_000)}`];
    for (const image of not) {
      const html = renderToStaticMarkup(<TrackIcon track={{ icon: "📖", config: { ...config, image } }} />);
      expect(html, image.slice(0, 40)).not.toContain("<img src=\"data:");
      expect(html, image.slice(0, 40)).not.toContain("example.com");
      expect(html, image.slice(0, 40)).toContain("/sprites/book-64.png");
    }
  });
});
