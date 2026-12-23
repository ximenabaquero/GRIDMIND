import { ICON_SIDE, cropOf, isDarkCutout, isIconImage } from "@/app/lib/trackImage";

/** The largest file read. The picture is shrunk anyway: this only keeps a huge one out of memory. */
export const MAX_FILE_BYTES = 12 * 1024 * 1024;
export const TOO_BIG = "Esa imagen pesa más de 12 MB. Elige una más liviana.";
export const UNREADABLE = "No se pudo leer esa imagen. Prueba con un PNG o un JPG.";
export const NOT_DRAWN = "No se pudo preparar esa imagen en este navegador. Prueba con una más pequeña.";

/** The side, at most, of the copy that is kept while the picture is brought closer. */
const WORK_SIDE = 1024;
/** What goes behind a dark drawing with a see-through background, which the app's dark tiles would hide. */
const LIGHT_BACK = "#F2EEFA";

/** Why a file can't be the icon, in words for the user. */
export class PictureError extends Error {}

/** The picture in `file`, ready to be drawn: its middle square, no larger than WORK_SIDE. A
 *  photo from a phone is tens of megabytes once opened: only this small copy is kept, and the
 *  photo is let go at once. Nothing leaves the device: it is read here. */
export async function readPicture(file: File): Promise<HTMLCanvasElement> {
  if (file.size > MAX_FILE_BYTES) throw new PictureError(TOO_BIG);
  let photo: ImageBitmap;
  try {
    // Turned as it was taken: a phone keeps the turn of a photo apart from its pixels.
    photo = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new PictureError(UNREADABLE);
  }
  try {
    const from = Math.min(photo.width, photo.height);
    if (from < 1) throw new PictureError(UNREADABLE);
    // A picture smaller than the copy is kept as it is, pixel by pixel.
    return draw(photo, (photo.width - from) / 2, (photo.height - from) / 2, from, Math.min(from, WORK_SIDE), from > WORK_SIDE);
  } finally {
    photo.close();
  }
}

/** `picture` as a track's icon: brought closer by `zoom`, as a small PNG written as a data
 *  URL. It is shrunk by halves, so thin lines don't break up. */
export function iconFrom(picture: HTMLCanvasElement, zoom: number): string {
  const crop = cropOf(picture.width, picture.height, zoom);
  // The first drawing: the icon's size times a power of two, no larger than the crop.
  let side = ICON_SIDE;
  while (side * 2 <= crop.side && side < ICON_SIDE * 16) side *= 2;
  // A picture smaller than the icon is pixel art more often than not: it grows without blur.
  let canvas = draw(picture, crop.x, crop.y, crop.side, side, crop.side >= ICON_SIDE);
  while (side > ICON_SIDE) {
    side /= 2;
    canvas = draw(canvas, 0, 0, canvas.width, side, true);
  }
  const url = onLightBack(canvas).toDataURL("image/png");
  if (!isIconImage(url)) throw new PictureError(NOT_DRAWN);
  return url;
}

/** `icon` over a light background when it is a dark drawing on nothing; as it is otherwise. */
function onLightBack(icon: HTMLCanvasElement): HTMLCanvasElement {
  const pixels = icon.getContext("2d")?.getImageData(0, 0, icon.width, icon.height).data;
  if (!pixels || !isDarkCutout(pixels)) return icon;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = icon.width;
  const context = canvas.getContext("2d");
  if (!context) return icon;
  context.fillStyle = LIGHT_BACK;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(icon, 0, 0);
  return canvas;
}

function draw(source: CanvasImageSource, x: number, y: number, from: number, to: number, smooth: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = to;
  const context = canvas.getContext("2d");
  if (!context) throw new PictureError(NOT_DRAWN);
  context.imageSmoothingEnabled = smooth;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, x, y, from, from, 0, 0, to, to);
  return canvas;
}
