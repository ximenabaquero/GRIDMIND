import type { TrackConfig } from "./types";

/** Side, in px, of the picture a track keeps as its icon. It is shown at 28 CSS px inside a
 *  tile, so 64 stays sharp on a phone's dense screen. */
export const ICON_SIDE = 64;
/** The longest picture a track keeps, as text: a 64px PNG of a photo is about 22,000. */
export const MAX_ICON_CHARS = 40_000;

// A PNG of exactly ICON_SIDE × ICON_SIDE: the first bytes of one (its signature and the size
// its header gives), as base64 writes them. A file that only says it is a PNG, or one that
// declares a huge size to exhaust the browser's memory, doesn't start like this.
const ICON_URL = /^data:image\/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABA[A-Za-z0-9+/]+={0,2}$/;

/** Whether `value` is a picture as the app saves one: a small PNG written as a data URL.
 *  Anything else (a link, another kind of file, text with quotes in it) is never drawn. */
export function isIconImage(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_ICON_CHARS && ICON_URL.test(value);
}

/** The picture `track` shows as its icon, if it has one. Its emoji stays: it is what a screen
 *  reader says, and what is drawn wherever the picture can't be. */
export function imageOf(track: { config: { image?: unknown } }): string | undefined {
  const image = track.config.image;
  return isIconImage(image) ? image : undefined;
}

/** `config` with `image` as its picture, or without one. */
export function withImage(config: TrackConfig, image: string | undefined): TrackConfig {
  const next: TrackConfig = { ...config };
  delete next.image;
  if (isIconImage(image)) next.image = image;
  return next;
}

/** Whether a picture (`rgba`: four numbers per pixel) is a dark drawing on a see-through
 *  background: on the app's dark tiles it would not be seen. */
export function isDarkCutout(rgba: ArrayLike<number>): boolean {
  let clear = 0;
  let inked = 0;
  let light = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) {
      clear++;
      continue;
    }
    inked++;
    light += 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
  }
  // A tenth of it see-through, and what is drawn about as dark as the tile itself.
  return inked > 0 && clear > (clear + inked) / 10 && light / inked < 70;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

/** The square of a `width` × `height` picture that becomes the icon: its middle, as large as
 *  it fits, and smaller the closer `zoom` brings it. */
export function cropOf(width: number, height: number, zoom = MIN_ZOOM): { x: number; y: number; side: number } {
  const close = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  const side = Math.min(width, height) / close;
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}
