"use client";
import { useEffect, useRef } from "react";
import { brighten, isFaint } from "./legibility";

/** The emoji is drawn this many times bigger, then averaged down to the grid. */
const SUPERSAMPLE = 4;
/** Color steps per channel (4 bits): a small palette, like the consoles'. */
const COLOR_STEP = 17;

/** Every size of an emoji is judged on this one drawing of it, so they all agree. */
const REFERENCE_GRID = 16;
/** An emoji with a skin tone: that color is its own, only its outline is made lighter. */
const SKIN_TONE = /[\u{1F3FB}-\u{1F3FF}]/u;

const cache = new Map<string, ImageData | null>();
const faintCache = new Map<string, boolean>();

/** `emoji` as grid×grid hard pixels (each one opaque or transparent, no soft edges), fitted
 *  to the square whatever the system's emoji font. Null if nothing could be drawn. */
function draw(emoji: string, grid: number): ImageData | null {
  let result: ImageData | null = null;
  const size = grid * SUPERSAMPLE * 2; // room around the glyph: fonts place it differently
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `${grid * SUPERSAMPLE}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    ctx.fillText(emoji, size / 2, size / 2);
    const source = ctx.getImageData(0, 0, size, size).data;

    // What was actually painted, as a centered square.
    let left = size, top = size, right = -1, bottom = -1;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (source[(y * size + x) * 4 + 3] < 32) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    if (right >= left) {
      const side = Math.max(right - left, bottom - top) + 1;
      const originX = (left + right + 1 - side) / 2;
      const originY = (top + bottom + 1 - side) / 2;
      const cell = side / grid;
      result = new ImageData(grid, grid);
      for (let gy = 0; gy < grid; gy++) {
        for (let gx = 0; gx < grid; gx++) {
          let r = 0, g = 0, b = 0, alpha = 0, count = 0;
          const x0 = Math.floor(originX + gx * cell), x1 = Math.ceil(originX + (gx + 1) * cell);
          const y0 = Math.floor(originY + gy * cell), y1 = Math.ceil(originY + (gy + 1) * cell);
          for (let y = Math.max(0, y0); y < Math.min(size, y1); y++) {
            for (let x = Math.max(0, x0); x < Math.min(size, x1); x++) {
              const i = (y * size + x) * 4;
              const a = source[i + 3];
              r += source[i] * a;
              g += source[i + 1] * a;
              b += source[i + 2] * a;
              alpha += a;
              count++;
            }
          }
          if (count === 0 || alpha / count < 128) continue;
          const o = (gy * grid + gx) * 4;
          result.data[o] = Math.round(r / alpha / COLOR_STEP) * COLOR_STEP;
          result.data[o + 1] = Math.round(g / alpha / COLOR_STEP) * COLOR_STEP;
          result.data[o + 2] = Math.round(b / alpha / COLOR_STEP) * COLOR_STEP;
          result.data[o + 3] = 255;
        }
      }
    }
  }
  return result;
}

/** Whether the system draws `emoji` so dark that it is lost on the frame of a track icon. */
function isFaintEmoji(emoji: string): boolean {
  let faint = faintCache.get(emoji);
  if (faint === undefined) {
    const reference = draw(emoji, REFERENCE_GRID);
    faint = reference !== null && isFaint(reference);
    faintCache.set(emoji, faint);
  }
  return faint;
}

/** The pixels of `emoji` to show: as drawn, or in light tones if they would be lost. */
function rasterize(emoji: string, grid: number): ImageData | null {
  const key = `${grid}:${emoji}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const result = draw(emoji, grid);
  if (result && isFaintEmoji(emoji)) brighten(result, SKIN_TONE.test(emoji));
  cache.set(key, result);
  return result;
}

interface PixelEmojiProps {
  /** The emoji (a track's icon: whatever the user chose). */
  emoji: string;
  /** Art pixels per side. */
  grid?: number;
  /** Screen pixels per art pixel. */
  scale?: number;
  className?: string;
}

/** An emoji as pixel art: drawn on a tiny canvas and scaled up without smoothing. The emoji
 *  itself stays in the text (it is what the server renders, what a screen reader reads, and
 *  what is shown if the canvas can't be used). */
export function PixelEmoji({ emoji, grid = 16, scale = 1, className = "" }: PixelEmojiProps) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = grid * scale;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const image = rasterize(emoji, grid);
    const ctx = image ? canvas.getContext("2d") : null;
    if (!image || !ctx) {
      delete wrap.dataset.pixelated;
      return;
    }
    ctx.putImageData(image, 0, 0);
    wrap.dataset.pixelated = "true";
  }, [emoji, grid]);

  return (
    <span
      ref={wrapRef}
      className={`group/emoji inline-flex shrink-0 items-center justify-center align-middle ${className}`}
      style={{ width: size, height: size }}
    >
      <span className="leading-none group-data-[pixelated]/emoji:sr-only" style={{ fontSize: Math.round(size * 0.8) }}>
        {emoji}
      </span>
      <canvas
        ref={canvasRef}
        width={grid}
        height={grid}
        aria-hidden="true"
        className="hidden group-data-[pixelated]/emoji:block"
        style={{ width: size, height: size }}
      />
    </span>
  );
}
