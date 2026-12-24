import type { SVGProps } from "react";
import { PixelSprite } from "./PixelSprite";

// One-color icons, drawn by hand on a small grid. "#" is ink.
const ICONS = {
  close: [
    "#.....#",
    ".#...#.",
    "..#.#..",
    "...#...",
    "..#.#..",
    ".#...#.",
    "#.....#",
  ],
  check: [
    "......#",
    ".....##",
    "#...##.",
    "##.##..",
    ".###...",
    "..#....",
  ],
  plus: [
    "..##..",
    "..##..",
    "######",
    "######",
    "..##..",
    "..##..",
  ],
  camera: [
    "..####.....",
    "###########",
    "####...####",
    "###.###.###",
    "###.###.###",
    "###.###.###",
    "####...####",
    "###########",
  ],
  pencil: [
    ".....##",
    "....###",
    "...###.",
    "..###..",
    ".###...",
    "#.#....",
    "##.....",
  ],
  page: [
    "######...",
    "#....##..",
    "#....#.#.",
    "#....####",
    "#.......#",
    "#.####..#",
    "#.......#",
    "#.####..#",
    "#.......#",
    "#.......#",
    "#########",
  ],
  arrowDown: [
    "#######",
    ".#####.",
    "..###..",
    "...#...",
  ],
  arrowRight: [
    "#...",
    "##..",
    "###.",
    "####",
    "###.",
    "##..",
    "#...",
  ],
  star: [
    "....#....",
    "....#....",
    "...###...",
    "#########",
    ".#######.",
    "..#####..",
    "..#####..",
    ".##...##.",
    ".#.....#.",
  ],
  sparkle: [
    "...#...",
    "...#...",
    "..###..",
    "#######",
    "..###..",
    "...#...",
    "...#...",
  ],
  bang: [
    "##",
    "##",
    "##",
    "##",
    "..",
    "##",
    "##",
  ],
  info: [
    ".#######.",
    "#.......#",
    "#...#...#",
    "#.......#",
    "#..##...#",
    "#...#...#",
    "#..###..#",
    "#.......#",
    ".#######.",
  ],
  pause: [
    "##..##",
    "##..##",
    "##..##",
    "##..##",
    "##..##",
    "##..##",
    "##..##",
  ],
  play: [
    "##....",
    "####..",
    "######",
    "######",
    "######",
    "####..",
    "##....",
  ],
  // Two arrows chasing each other: something that comes back.
  repeat: [
    ".....#...",
    ".######..",
    "#....#..#",
    "#.......#",
    "#.......#",
    "#..#....#",
    "..######.",
    "...#.....",
  ],
  clip: [
    "..###..",
    ".#...#.",
    ".#.#.#.",
    ".#.#.#.",
    ".#.#.#.",
    ".#.#.#.",
    ".#.###.",
    ".#.....",
    "..####.",
  ],
  tilde: [
    ".##...#",
    "#..#..#",
    "#...##.",
  ],
  flame: [
    "..#..",
    ".##..",
    ".###.",
    "##.##",
    "##.##",
    ".###.",
  ],
  grip: [
    "#.#",
    "...",
    "#.#",
    "...",
    "#.#",
  ],
  download: [
    "...##...",
    "...##...",
    "...##...",
    "#..##..#",
    "########",
    ".######.",
    "..####..",
    "...##...",
    "........",
    "########",
  ],
  noSignal: [
    "#.....#.....",
    ".#...#......",
    "..#.#.......",
    "...#......##",
    "..#.#.....##",
    ".#...#.##.##",
    "#.....###.##",
    "....##.##.##",
    "....##.##.##",
    ".##.##.##.##",
    ".##.##.##.##",
  ],
  // The tiles of public/sprites, for where one is too big to read (see TrackIcon).
  dumbbell: [
    ".##.....##.",
    "###.....###",
    "###########",
    "###########",
    "###.....###",
    ".##.....##.",
  ],
  book: [
    ".###.###.",
    "#...#...#",
    "#...#...#",
    "#...#...#",
    "#...#...#",
    "####.####",
    "...###...",
  ],
  ghost: [
    ".#####.",
    "#######",
    "##.#.##",
    "##.#.##",
    "#######",
    "#######",
    "#######",
    "#.#.#.#",
  ],
  trash: [
    "...###...",
    "#########",
    ".#######.",
    ".#.#.#.#.",
    ".#.#.#.#.",
    ".#.#.#.#.",
    ".#.#.#.#.",
    ".#######.",
  ],
  calendar: [
    "..#...#..",
    "#########",
    "#########",
    "#.......#",
    "#.#.#.#.#",
    "#.......#",
    "#.#.#.#.#",
    "#########",
  ],
  // The board: rows of squares.
  grid: [
    "##.##.##",
    "##.##.##",
    "........",
    "##.##.##",
    "##.##.##",
    "........",
    "##.##.##",
    "##.##.##",
  ],
} as const satisfies Record<string, readonly string[]>;

export type PixelIconName = keyof typeof ICONS;

const INK = { "#": "currentColor" } as const;

interface PixelIconProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height" | "viewBox" | "name"> {
  name: PixelIconName;
  /** Screen pixels per art pixel (2 by default: the grid of the whole interface). */
  scale?: number;
}

/** An icon of the pixel set, in the current text color. Decorative unless given an aria-label. */
export function PixelIcon({ name, scale = 2, ...props }: PixelIconProps) {
  return <PixelSprite rows={ICONS[name]} palette={INK} scale={scale} {...props} />;
}

interface PixelGlyphProps {
  /** The character as it is written in the text ("✓", "⏸"). */
  char: string;
  /** The icon drawn in its place. */
  icon: PixelIconName;
  scale?: number;
  className?: string;
}

/** A symbol inside a text ("✓ Guardado", "⏸ Pausar") drawn as a pixel icon. The character
 *  itself stays in the text, hidden from sight: the accessible name doesn't change. */
export function PixelGlyph({ char, icon, scale, className }: PixelGlyphProps) {
  return (
    <>
      <span className="sr-only">{char}</span>
      <PixelIcon name={icon} scale={scale} className={className} />
    </>
  );
}
