"use client";
import { PixelEmoji } from "./PixelEmoji";
import { PixelIcon } from "./PixelIcon";
import { PixelTile } from "./PixelTile";
import type { PixelTileName } from "./PixelTile";

// Which tile draws each emoji. Presentation only: a track still keeps its emoji. Keyed by
// the emoji's first code point, so "🗓️" and "🏋️‍♀️" find theirs.
const TILES: Readonly<Record<string, PixelTileName>> = {
  "💪": "dumbbell", "🏋": "dumbbell",
  "📖": "book", "📚": "book", "📕": "book", "📗": "book", "📘": "book", "📙": "book", "📓": "book", "📔": "book", "📒": "book",
  "⭐": "star", "🌟": "star",
  "📷": "camera", "📸": "camera",
  "📅": "calendar", "📆": "calendar", "🗓": "calendar",
  "👻": "ghost",
};

/** The tile that draws `emoji`, if there is one. */
export function tileOf(emoji: string): PixelTileName | null {
  const first = Array.from(emoji)[0];
  return (first && TILES[first]) || null;
}

/** Below this a framed tile can't be read: a one-color drawing is shown instead. */
const MIN_TILE = 28;

interface TrackIconProps {
  /** The icon as it is stored: an emoji. */
  emoji: string;
  /** Side in px: 16 (inside a line of text), or 32 and up (a tile). */
  size?: number;
  className?: string;
}

/** The icon of a track (or any emoji that stands for something), never as the system draws
 *  it. With a picture in public/sprites: its tile, or its one-color drawing inside a line of
 *  text. Without one: the emoji turned into hard pixels (PixelEmoji, which lightens the ones
 *  too dark for the frame), framed like a tile when it is as big as one. The emoji itself
 *  stays in the text, out of sight, so what a screen reader says doesn't change. */
export function TrackIcon({ emoji, size = 32, className = "" }: TrackIconProps) {
  const tile = tileOf(emoji);
  if (size < MIN_TILE) {
    if (!tile) return <PixelEmoji emoji={emoji} className={className} />;
    return (
      <span className={`inline-flex shrink-0 align-[-2px] ${className}`}>
        <span className="sr-only">{emoji}</span>
        <PixelIcon name={tile} />
      </span>
    );
  }
  if (tile) {
    return (
      <span className={`inline-flex shrink-0 align-middle ${className}`}>
        <PixelTile name={tile} size={size} />
        <span className="sr-only">{emoji}</span>
      </span>
    );
  }
  // The frame and the fill of the tiles; the emoji in art pixels of 2px or more.
  return (
    <span
      className={`pixel-box inline-flex shrink-0 items-center justify-center align-middle [--box-fill:#220D36] [--box-frame:#5C3E85] ${className}`}
      style={{ width: size, height: size }}
    >
      <PixelEmoji emoji={emoji} grid={12} scale={Math.max(2, Math.floor((size - 8) / 12))} />
    </span>
  );
}
