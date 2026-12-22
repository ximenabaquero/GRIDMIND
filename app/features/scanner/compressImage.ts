import { ScanError } from "./scanError";

const MAX_SIDE = 1280;
const JPEG_QUALITY = 0.82;

const NOT_AN_IMAGE_ERROR = "Ese archivo no es una imagen. Elige una foto o un pantallazo.";
const UNREADABLE_ERROR = "No se pudo abrir esa imagen: puede estar dañada o en un formato que tu navegador no lee. Prueba con otra.";

export interface CompressedImage {
  base64: string;
  mimeType: "image/jpeg";
  /** The same image, to show it. */
  dataUrl: string;
}

/** The size of `width` × `height` with its longest side at most `maxSide`. Never enlarges. */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Shrinks a photo in the browser so it uploads fast on mobile data and costs few
 *  tokens. Rejects with a ScanError when the file isn't an image it can open. */
export async function compressImage(file: File): Promise<CompressedImage> {
  // Some systems don't know the type and leave it empty: decoding will tell.
  if (file.type && !file.type.startsWith("image/")) throw new ScanError(NOT_AN_IMAGE_ERROR);

  const url = URL.createObjectURL(file);
  try {
    // An <img> applies the photo's EXIF rotation, and so does drawing it.
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("The image has no size");

    const { width, height } = fitWithin(image.naturalWidth, image.naturalHeight, MAX_SIDE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D context");
    // JPEG has no transparency: without this, a transparent PNG gets a black background.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    const base64 = dataUrl.split(",")[1];
    if (!base64) throw new Error("Empty canvas");
    return { base64, mimeType: "image/jpeg", dataUrl };
  } catch (err) {
    console.error("[compressImage] Failed to read the image:", err);
    throw new ScanError(UNREADABLE_ERROR);
  } finally {
    URL.revokeObjectURL(url);
  }
}
