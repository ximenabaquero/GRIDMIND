import { bitmapPath } from "@/app/components/pixel/PixelSprite";
import type { BossEyes, BossLook, BossTint } from "./bosses";

// Original art: a hooded shadow, 16×16. "o" rim, "b" body, "d" shade.
const BODY = [
  ".......oo.......",
  "......obbo......",
  ".....obbbbo.....",
  "....obbbbbdo....",
  "...obbbbbbbdo...",
  "..obbbbbbbbbdo..",
  "..obbbbbbbbbdo..",
  "..obbbbbbbbbdo..",
  "..obbbbbbbbbdo..",
  ".obbbbbbbbbbbdo.",
  ".obbbbbbbbbbbdo.",
  "obbbbbbbbbbbbbdo",
];
// The hem of the cloak (rows 12 to 15), in its two frames.
const HEM = [
  [
    "obbobbbbbbbbobdo",
    ".oo.obbbbbdo.oo.",
    ".....obbbdo.....",
    "......oooo......",
  ],
  [
    "obbbbbbbbbbbbbdo",
    "obo.obbbbbdo.odo",
    ".o...obbbdo...o.",
    "......oooo......",
  ],
];
const HEM_ROW = BODY.length;

// Eyes: rows 5 to 7 of the sprite. "e" is light.
const EYES: Record<BossEyes | "crossed" | "halfCrossed", readonly string[]> = {
  sleepy:  ["................", "................", "....eee..eee...."],
  uneven:  ["..........ee....", "....ee....ee....", "....ee....ee...."],
  droopy:  ["................", ".....ee..ee.....", "....ee....ee...."],
  content: ["................", ".....e....e.....", "....e.e..e.e...."],
  angry:   ["................", "....ee....ee....", ".....ee..ee....."],
  round:   ["................", "....ee....ee....", "....ee....ee...."],
  cyclops: [".......ee.......", "......eeee......", ".......ee......."],
  hollow:  ["....eee..eee....", "....e.e..e.e....", "....eee..eee...."],
  wide:    ["....ee....ee....", "....ee....ee....", "....ee....ee...."],
  // After a fight: both eyes crossed out, or only the left one.
  crossed: ["....e.e..e.e....", ".....e....e.....", "....e.e..e.e...."],
  halfCrossed: ["....e.e.........", ".....e....ee....", "....e.e...ee...."],
};
const EYES_ROW = 5;
// The grin of a boss that got away: rows 9 and 10.
const GRIN = [".....e....e.....", "......eeee......"];
const GRIN_ROW = 9;

const TINTS: Record<BossTint | "beaten" | "hidden", { o: string; b: string; d: string }> = {
  violet: { o: "#8B5CF6", b: "#4C1D95", d: "#2E1045" },
  deep: { o: "#8B5CF6", b: "#2E1045", d: "#1E112A" },
  bright: { o: "#A78BFA", b: "#4C1D95", d: "#2E1045" },
  // A beaten boss fades; one that hasn't arrived yet is only an outline.
  beaten: { o: "#4B3F5C", b: "#1E112A", d: "#1E112A" },
  hidden: { o: "#4C1D95", b: "#000000", d: "#000000" },
};

/** idle: alive, floating. defeated: beaten, eyes crossed out. wounded: one eye crossed out.
 *  escaped: it got away, grinning. hidden: still to come, an outline with eyes. */
export type BossSpriteState = "idle" | "defeated" | "wounded" | "escaped" | "hidden";

interface BossSpriteProps {
  look: BossLook;
  state?: BossSpriteState;
  /** Screen pixels per art pixel: 3 in the card, 6 in the result modal. */
  scale?: number;
  className?: string;
}

/** The weekly boss: one shadow for all of them, told apart by `look`. Alive, it floats in two
 *  frames and blinks (not under prefers-reduced-motion). Decorative: its name is in the text. */
export function BossSprite({ look, state = "idle", scale = 3, className = "" }: BossSpriteProps) {
  const tint = TINTS[state === "defeated" ? "beaten" : state === "hidden" ? "hidden" : look.tint];
  const eyes = EYES[state === "defeated" ? "crossed" : state === "wounded" ? "halfCrossed" : look.eyes];
  const eyeColor = state === "defeated" ? "#8E84A8" : look.fierce ? "#F43F5E" : "#FFFFFF";
  const alive = state === "idle" || state === "hidden";
  const part = (rows: readonly string[], fromRow: number) =>
    (["o", "b", "d"] as const).map((char) => (
      <path key={char} d={bitmapPath(rows, char)} fill={tint[char]} transform={`translate(0 ${fromRow})`} />
    ));

  return (
    <svg
      aria-hidden="true"
      width={16 * scale}
      height={17 * scale}
      // One row of air above: the floating frame moves up by one art pixel.
      viewBox="0 -1 16 17"
      shapeRendering="crispEdges"
      className={`shrink-0 ${className}`}
    >
      <g className={alive ? "boss-float" : undefined}>
        {part(BODY, 0)}
        <g className={alive ? "boss-frame-a" : undefined}>{part(HEM[0], HEM_ROW)}</g>
        {alive && <g className="boss-frame-b">{part(HEM[1], HEM_ROW)}</g>}
        <path
          d={bitmapPath(eyes, "e")}
          fill={eyeColor}
          transform={`translate(0 ${EYES_ROW})`}
          className={alive ? "boss-eyes" : undefined}
        />
        {state === "escaped" && <path d={bitmapPath(GRIN, "e")} fill="#C4B5FD" transform={`translate(0 ${GRIN_ROW})`} />}
      </g>
    </svg>
  );
}
