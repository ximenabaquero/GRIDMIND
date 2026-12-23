/** The tiles of public/sprites: square pixel art with its own frame, in 32, 64, 128 and 192px files. */
export type PixelTileName = "dumbbell" | "book" | "star" | "camera" | "calendar" | "ghost";

const FILE_SIZES = [32, 64, 128, 192];

interface PixelTileProps {
  name: PixelTileName;
  /** Side in CSS px, 32 or more: a framed tile can't be read below that. 32, 64 or 128
   *  match a file one to one on most screens. */
  size?: number;
  className?: string;
}

/** A tile drawn without smoothing. The browser takes the file closest to the size on screen
 *  (`srcset` by width), so the pixels are never squeezed. Decorative: what it stands for is
 *  written next to it. */
export function PixelTile({ name, size = 32, className = "" }: PixelTileProps) {
  return (
    <picture className={`inline-flex shrink-0 ${className}`}>
      <img
        src={`/sprites/${name}-64.png`}
        srcSet={FILE_SIZES.map((w) => `/sprites/${name}-${w}.png ${w}w`).join(", ")}
        sizes={`${size}px`}
        width={size}
        height={size}
        alt=""
        decoding="async"
        draggable={false}
        className="pixel-art block"
        style={{ width: size, height: size }}
      />
    </picture>
  );
}
