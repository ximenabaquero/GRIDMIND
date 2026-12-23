import { bitmapPath } from "@/app/components/pixel/PixelSprite";
import { MONSTER_ART, MONSTER_PALETTE, MONSTER_SWEAT } from "./monsterArt";

/** One creature per weekly boss (bosses.ts says which). */
export type MonsterId = keyof typeof MONSTER_ART;
export const MONSTER_IDS = Object.keys(MONSTER_ART) as MonsterId[];

/** The side of every bitmap, in art pixels. */
export const MONSTER_SIZE = 32;

const COLORS = Object.entries(MONSTER_PALETTE);
// The paths of a bitmap are the same every time: drawn once, kept by the rows themselves.
const drawn = new WeakMap<readonly string[], { color: string; d: string }[]>();

function pathsOf(rows: readonly string[]) {
  let paths = drawn.get(rows);
  if (!paths) {
    paths = COLORS.map(([char, color]) => ({ color, d: bitmapPath(rows, char) })).filter((path) => path.d !== "");
    drawn.set(rows, paths);
  }
  return paths;
}

/** A bitmap, or a piece of one placed at (x, y). */
function Bitmap({ rows, x = 0, y = 0, className }: { rows: readonly string[]; x?: number; y?: number; className?: string }) {
  return (
    <g transform={x || y ? `translate(${x} ${y})` : undefined}>
      <g className={className}>
        {pathsOf(rows).map(({ color, d }) => (
          <path key={color} d={d} fill={color} />
        ))}
      </g>
    </g>
  );
}

interface MonsterSpriteProps {
  monster: MonsterId;
  /** hurt: eyes shut tight and mouth open, for a blow and for a beaten boss. */
  face?: "idle" | "hurt";
  /** It blinks now and then (not under prefers-reduced-motion). */
  blinks?: boolean;
  /** A drop of sweat next to it. */
  sweats?: boolean;
  /** Side in px. Multiples of 32 keep the pixels square. */
  size?: number;
  className?: string;
}

/** A boss's creature, drawn from its bitmap as crisp SVG rectangles. Decorative. */
export function MonsterSprite({ monster, face = "idle", blinks = false, sweats = false, size = 64, className = "" }: MonsterSpriteProps) {
  const art = MONSTER_ART[monster];
  return (
    <svg
      aria-hidden="true"
      data-monster={monster}
      data-monster-face={face}
      width={size}
      height={size}
      viewBox={`0 0 ${MONSTER_SIZE} ${MONSTER_SIZE}`}
      shapeRendering="crispEdges"
      className={`shrink-0 ${className}`}
    >
      <Bitmap rows={art.body} />
      {face === "hurt" ? (
        <Bitmap rows={art.hurt.rows} x={art.hurt.x} y={art.hurt.y} />
      ) : (
        blinks && <Bitmap rows={art.blink.rows} x={art.blink.x} y={art.blink.y} className="boss-blink" />
      )}
      {sweats && <Bitmap rows={MONSTER_SWEAT} x={art.sweat[0]} y={art.sweat[1]} className="boss-sweat" />}
    </svg>
  );
}
