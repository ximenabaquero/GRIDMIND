// Keeps a track's icon readable on the dark frame it sits on (see TrackIcon). Some emojis
// are drawn almost black (a silhouette, a briefcase, a black cat): on #220D36 they all but
// disappear, while a guitar or a plant stand out by themselves: by being light, or by
// their color (a dark red is still nothing like the violet of the frame).

/** A drawing as `ImageData` holds it: RGBA, row by row. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** Under this contrast with the frame a pixel is hard to see, unless its color is vivid. */
const FAINT_CONTRAST = 4;
/** How far from the frame's color (OKLab, lightness apart) a pixel is vivid. */
const VIVID = 0.12;
/** A vivid pixel is seen well from this contrast on: what WCAG asks of a drawing. */
const VIVID_CONTRAST = 3;
/** With this share of its pixels hard to see, the whole drawing is faint. */
const FAINT_SHARE = 0.5;
/** In a faint drawing, every pixel under this contrast is repainted: a little above
 *  FAINT_CONTRAST, so tones that are almost the same go together. */
const KEEP_CONTRAST = 4.5;
/** A repainted pixel that was this much lighter than the darkest one gets the lighter tone. */
const TONE_STEP = 1.5;

const OUTLINE = [0xe9, 0xe4, 0xff] as const; // #E9E4FF
const LIGHT = [0xc4, 0xb5, 0xfd] as const; // #C4B5FD
const BODY = [0xa7, 0x8b, 0xfa] as const; // #A78BFA

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance, as WCAG defines it. */
function luminance(r: number, g: number, b: number): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The two axes of color of OKLab (green-red, blue-yellow), where equal distances look
 *  about equally different. */
function tint(r: number, g: number, b: number): [number, number] {
  const [lr, lg, lb] = [channel(r), channel(g), channel(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** The fill of the frame of a track icon. */
const FRAME = [0x22, 0x0d, 0x36] as const;
const FRAME_LIGHT = luminance(...FRAME);
const FRAME_TINT = tint(...FRAME);

const contrast = (lighter: number, darker: number) => (lighter + 0.05) / (darker + 0.05);

/** Whether a pixel of that color and lightness is seen well on the frame. */
function standsOut(r: number, g: number, b: number, light: number, minContrast: number): boolean {
  const onFrame = contrast(light, FRAME_LIGHT);
  if (onFrame >= minContrast) return true;
  if (onFrame < VIVID_CONTRAST) return false;
  const [greenRed, blueYellow] = tint(r, g, b);
  return Math.hypot(greenRed - FRAME_TINT[0], blueYellow - FRAME_TINT[1]) >= VIVID;
}

/** Whether most of the drawing is hard to see on the frame. */
export function isFaint({ data }: Pixels): boolean {
  let solid = 0;
  let faint = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    solid++;
    const light = luminance(data[i], data[i + 1], data[i + 2]);
    if (!standsOut(data[i], data[i + 1], data[i + 2], light, FAINT_CONTRAST)) faint++;
  }
  return solid > 0 && faint / solid >= FAINT_SHARE;
}

/** Repaints, in place, the pixels of a faint drawing that are hard to see: its outline almost
 *  white, the rest in lavender (two tones, the lighter one for what was lighter). What
 *  already stood out keeps its color.
 *  `outlineOnly`: only the outline, for a drawing whose own colors say something (a skin tone). */
export function brighten({ width, height, data }: Pixels, outlineOnly = false): void {
  const solid = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 0;

  const dim: { at: number; light: number; edge: boolean }[] = [];
  let darkest = 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!solid(x, y)) continue;
      const at = (y * width + x) * 4;
      const light = luminance(data[at], data[at + 1], data[at + 2]);
      if (standsOut(data[at], data[at + 1], data[at + 2], light, KEEP_CONTRAST)) continue;
      const edge = !solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y - 1) || !solid(x, y + 1);
      dim.push({ at, light, edge });
      if (light < darkest) darkest = light;
    }
  }

  for (const { at, light, edge } of dim) {
    if (outlineOnly && !edge) continue;
    const [r, g, b] = edge ? OUTLINE : contrast(light, darkest) >= TONE_STEP ? LIGHT : BODY;
    data[at] = r;
    data[at + 1] = g;
    data[at + 2] = b;
  }
}
