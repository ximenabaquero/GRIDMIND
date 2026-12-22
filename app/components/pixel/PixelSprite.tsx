import type { SVGProps } from "react";

/** SVG path of every pixel of `rows` drawn with `char`: one rectangle per horizontal run. */
export function bitmapPath(rows: readonly string[], char: string): string {
  let d = "";
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== char) {
        x++;
        continue;
      }
      let end = x;
      while (row[end] === char) end++;
      d += `M${x} ${y}h${end - x}v1H${x}z`;
      x = end;
    }
  });
  return d;
}

interface PixelSpriteProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height" | "viewBox"> {
  /** The bitmap: one string per row, one character per pixel. */
  rows: readonly string[];
  /** The color of each character. Characters left out are transparent. */
  palette: Readonly<Record<string, string>>;
  /** Screen pixels per art pixel. Whole numbers keep the pixels square. */
  scale?: number;
}

/** A bitmap drawn as crisp SVG rectangles, original art kept in code as rows of characters. */
export function PixelSprite({ rows, palette, scale = 2, className = "", ...props }: PixelSpriteProps) {
  const width = rows[0]?.length ?? 0;
  const height = rows.length;
  return (
    <svg
      aria-hidden="true"
      {...props}
      width={width * scale}
      height={height * scale}
      viewBox={`0 0 ${width} ${height}`}
      shapeRendering="crispEdges"
      className={`shrink-0 ${className}`}
    >
      {Object.entries(palette).map(([char, color]) => (
        <path key={char} d={bitmapPath(rows, char)} fill={color} />
      ))}
    </svg>
  );
}
