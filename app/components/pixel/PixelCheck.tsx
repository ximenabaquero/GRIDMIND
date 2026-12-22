import { PixelSprite } from "./PixelSprite";

// The same bitmaps as the native `pixel-checkbox` in globals.css.
const OFF = [
  "##.......##",
  "#.........#",
  "#.........#",
  "#.........#",
  "#.........#",
  "#.........#",
  "##.......##",
];
const ON = [
  "##.......##",
  "#..x...x..#",
  "#...x.x...#",
  "#....x....#",
  "#...x.x...#",
  "#..x...x..#",
  "##.......##",
];
const OFF_PALETTE = { "#": "var(--text-secondary)" };

interface PixelCheckProps {
  checked: boolean;
  /** The color of the "X" (a track's color). Lavender by default. */
  color?: string;
  className?: string;
}

/** The picture of a checkbox, "[ ]" or "[X]". Only the picture: it goes inside the button
 *  (or next to the input) that says what it checks. */
export function PixelCheck({ checked, color = "var(--accent)", className }: PixelCheckProps) {
  return (
    <PixelSprite
      rows={checked ? ON : OFF}
      palette={checked ? { "#": "var(--text-primary)", x: color } : OFF_PALETTE}
      className={className}
    />
  );
}
