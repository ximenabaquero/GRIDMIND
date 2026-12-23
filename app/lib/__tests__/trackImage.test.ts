import { describe, expect, it } from "vitest";
import { MAX_ICON_CHARS, cropOf, imageOf, isDarkCutout, isIconImage, withImage } from "@/app/lib/trackImage";
import type { TrackConfig } from "@/app/lib/types";

// A real PNG of 64 × 64, the only size the app saves.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAZUlEQVR42u3QQREAAAQAMBHFEVErcjh7rMCisuezECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAu5b6obyWcim/tMAAAAASUVORK5CYII=";
/** How every picture the app saves starts: a PNG's signature and a header that says 64 × 64. */
const START = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABA";
const OTHER = `${START}AAAA`;
// A PNG of one pixel: a picture, but not one the app made.
const TINY =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==";

const config: TrackConfig = {
  kind: "task-based",
  reflectionLevel: "none",
  reflectionFields: { hasNotes: false, hasRating: false, hasMetric: false },
  repeats: [{ id: "r1", text: "Repaso", days: [0, 2], start: "2026-12-14" }],
};

describe("isIconImage", () => {
  it("takes a small PNG written as a data URL", () => {
    expect(isIconImage(PNG)).toBe(true);
  });

  it("takes nothing that isn't one", () => {
    const not = [
      undefined,
      null,
      42,
      "",
      "🎯",
      "https://example.com/logo.png",
      "javascript:alert(1)",
      "data:text/html;base64,PGI+",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "data:image/png;base64,",
      "data:image/png;base64,AAAA",
      START,
      TINY,
      // A GIF that says it is a PNG.
      "data:image/png;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=",
      `${PNG}") ; background: url("https://example.com/x`,
      `${PNG}\n`,
      ` ${PNG}`,
    ];
    for (const value of not) expect(isIconImage(value), String(value)).toBe(false);
  });

  it("takes a picture as long as the app saves, and not one character more", () => {
    const longest = `${START}${"A".repeat(MAX_ICON_CHARS - START.length)}`;
    expect(longest).toHaveLength(MAX_ICON_CHARS);
    expect(isIconImage(longest)).toBe(true);
    expect(isIconImage(`${longest}A`)).toBe(false);
  });
});

describe("imageOf", () => {
  it("is the track's picture when it has one", () => {
    expect(imageOf({ config: { ...config, image: PNG } })).toBe(PNG);
  });

  it("is nothing without one, or with something that isn't a picture", () => {
    expect(imageOf({ config })).toBeUndefined();
    expect(imageOf({ config: { image: "https://example.com/logo.png" } })).toBeUndefined();
  });
});

describe("withImage", () => {
  it("puts the picture in, and leaves the rest as it was", () => {
    const next = withImage(config, PNG);
    expect(next).toEqual({ ...config, image: PNG });
    expect(config).not.toHaveProperty("image");
  });

  it("replaces the one there was", () => {
    expect(withImage({ ...config, image: PNG }, OTHER).image).toBe(OTHER);
  });

  it("takes it out when there is none, or when it isn't a picture", () => {
    expect(withImage({ ...config, image: PNG }, undefined)).toEqual(config);
    expect(withImage({ ...config, image: PNG }, undefined)).not.toHaveProperty("image");
    expect(withImage(config, "https://example.com/logo.png")).not.toHaveProperty("image");
  });
});

describe("isDarkCutout", () => {
  /** A picture of `count` pixels, each `[r, g, b, a]`, from a list of [pixel, how many]. */
  const picture = (...parts: [number[], number][]) => parts.flatMap(([pixel, count]) => Array.from({ length: count }, () => pixel).flat());
  const CLEAR = [0, 0, 0, 0];

  it("is a dark drawing on a see-through background", () => {
    expect(isDarkCutout(picture([[0, 0, 0, 255], 300], [CLEAR, 700]))).toBe(true);
    expect(isDarkCutout(picture([[40, 20, 60, 255], 500], [CLEAR, 500]))).toBe(true);
  });

  it("isn't a light or a colourful one, which the dark tile already shows", () => {
    expect(isDarkCutout(picture([[255, 255, 255, 255], 300], [CLEAR, 700]))).toBe(false);
    expect(isDarkCutout(picture([[20, 184, 166, 255], 300], [CLEAR, 700]))).toBe(false);
  });

  it("isn't a picture with a background of its own, however dark", () => {
    expect(isDarkCutout(picture([[0, 0, 0, 255], 1000]))).toBe(false);
    expect(isDarkCutout(picture([[0, 0, 0, 255], 950], [CLEAR, 50]))).toBe(false);
    // A black letter on a light background.
    expect(isDarkCutout(picture([[0, 0, 0, 255], 200], [[200, 240, 220, 255], 800]))).toBe(false);
  });

  it("isn't an empty picture", () => {
    expect(isDarkCutout(picture([CLEAR, 1000]))).toBe(false);
    expect(isDarkCutout([])).toBe(false);
  });
});

describe("cropOf", () => {
  it("takes the whole of a square picture", () => {
    expect(cropOf(640, 640)).toEqual({ x: 0, y: 0, side: 640 });
  });

  it("takes the middle square of a wide or a tall one", () => {
    expect(cropOf(800, 400)).toEqual({ x: 200, y: 0, side: 400 });
    expect(cropOf(300, 900)).toEqual({ x: 0, y: 300, side: 300 });
  });

  it("takes a smaller square, still in the middle, the closer it is brought", () => {
    expect(cropOf(640, 640, 2)).toEqual({ x: 160, y: 160, side: 320 });
  });

  it("never goes further than the whole picture nor closer than three times", () => {
    expect(cropOf(600, 600, 0.2)).toEqual(cropOf(600, 600, 1));
    expect(cropOf(600, 600, 10)).toEqual({ x: 200, y: 200, side: 200 });
  });
});
