import { describe, expect, it } from "vitest";
import { brighten, isFaint } from "../legibility";
import type { Pixels } from "../legibility";

const COLORS: Record<string, readonly [number, number, number]> = {
  d: [0x55, 0x33, 0x88], // the dark purple of a silhouette emoji
  k: [0x11, 0x11, 0x11], // almost black
  m: [0x77, 0x55, 0x55], // a dark brown, clearly lighter than `k`
  w: [0xff, 0xff, 0xff],
  o: [0xff, 0x88, 0x22], // orange
  r: [0xcc, 0x33, 0x55], // the dark red of a guitar: not light, but nothing like the frame
  b: [0x88, 0x11, 0x22], // a red too dark to be seen, vivid or not
};

/** A drawing out of rows of letters ("." is a transparent pixel). */
function drawing(rows: string[]): Pixels {
  const width = rows[0].length;
  const data = new Uint8ClampedArray(width * rows.length * 4);
  rows.forEach((row, y) =>
    [...row].forEach((letter, x) => {
      if (letter === ".") return;
      data.set([...COLORS[letter], 255], (y * width + x) * 4);
    })
  );
  return { width, height: rows.length, data };
}

/** The drawing back as rows of hex colors ("." for a transparent pixel). */
function colors({ width, height, data }: Pixels): string[][] {
  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const at = (y * width + x) * 4;
      if (data[at + 3] === 0) return ".";
      return [data[at], data[at + 1], data[at + 2]].map((v) => v.toString(16).padStart(2, "0")).join("");
    })
  );
}

describe("isFaint", () => {
  it("a dark silhouette is faint", () => {
    expect(isFaint(drawing(["ddd", "ddd", "ddd"]))).toBe(true);
  });

  it("a light or colorful drawing is not", () => {
    expect(isFaint(drawing(["www", "ooo", "www"]))).toBe(false);
  });

  it("neither is a dark one of a vivid color", () => {
    expect(isFaint(drawing(["rrr", "rrr"]))).toBe(false);
  });

  it("but a vivid color can be too dark as well", () => {
    expect(isFaint(drawing(["bbb", "bbb"]))).toBe(true);
  });

  it("half of the pixels dark is enough; fewer is not", () => {
    expect(isFaint(drawing(["ddww"]))).toBe(true);
    expect(isFaint(drawing(["dwww"]))).toBe(false);
  });

  it("transparent pixels don't count, and an empty drawing is not faint", () => {
    expect(isFaint(drawing(["d...", "...."]))).toBe(true);
    expect(isFaint(drawing(["....", "...."]))).toBe(false);
  });
});

describe("brighten", () => {
  it("paints the outline almost white and the inside lavender", () => {
    const pixels = drawing(["ddd", "ddd", "ddd"]);
    brighten(pixels);
    expect(colors(pixels)).toEqual([
      ["e9e4ff", "e9e4ff", "e9e4ff"],
      ["e9e4ff", "a78bfa", "e9e4ff"],
      ["e9e4ff", "e9e4ff", "e9e4ff"],
    ]);
  });

  it("a pixel next to a transparent one is outline too", () => {
    const pixels = drawing(["dddd", "dd.d", "dddd", "dddd"]);
    brighten(pixels);
    // (1,1) touches the hole; (1,2) and (2,2) touch it too or the border.
    expect(colors(pixels)[1]).toEqual(["e9e4ff", "e9e4ff", ".", "e9e4ff"]);
    expect(colors(pixels)[2]).toEqual(["e9e4ff", "a78bfa", "e9e4ff", "e9e4ff"]);
  });

  it("what was clearly lighter inside gets the lighter lavender", () => {
    const pixels = drawing(["kkkkk", "kkmkk", "kkkkk"]);
    brighten(pixels);
    expect(colors(pixels)[1]).toEqual(["e9e4ff", "a78bfa", "c4b5fd", "a78bfa", "e9e4ff"]);
  });

  it("what already stood out keeps its color, on the outline too", () => {
    const pixels = drawing(["dod", "dwd", "drd"]);
    brighten(pixels);
    expect(colors(pixels)).toEqual([
      ["e9e4ff", "ff8822", "e9e4ff"],
      ["e9e4ff", "ffffff", "e9e4ff"],
      ["e9e4ff", "cc3355", "e9e4ff"],
    ]);
  });

  it("outlineOnly leaves the inside as it was", () => {
    const pixels = drawing(["mmm", "mmm", "mmm"]);
    brighten(pixels, true);
    expect(colors(pixels)[1]).toEqual(["e9e4ff", "775555", "e9e4ff"]);
  });

  it("never touches transparency", () => {
    const pixels = drawing([".d.", "ddd", ".d."]);
    brighten(pixels);
    expect(colors(pixels)[0]).toEqual([".", "e9e4ff", "."]);
    expect([...pixels.data].filter((_, i) => i % 4 === 3)).toEqual([0, 255, 0, 255, 255, 255, 0, 255, 0]);
  });
});
