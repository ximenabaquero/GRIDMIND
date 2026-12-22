/** Width of a block plus its gap, in px, from the roomiest to the tightest. */
const PITCHES = [8, 6, 4];
const GAP = 2;

/** How to draw `max` units in at most `cap` px: one block per unit while they fit; otherwise
 *  as many 2px blocks as fit, lit in proportion (never all lit below the maximum, never all
 *  dark above zero). */
export function meterLayout(value: number, max: number, cap: number): { pitch: number; blocks: number; lit: number } {
  const clamped = Math.max(0, Math.min(value, max));
  const pitch = PITCHES.find((p) => max * p - GAP <= cap);
  if (pitch) return { pitch, blocks: max, lit: clamped };
  const tightest = PITCHES[PITCHES.length - 1];
  const blocks = Math.max(1, Math.floor((cap + GAP) / tightest));
  const lit =
    clamped <= 0 ? 0 : clamped >= max ? blocks : Math.max(1, Math.min(blocks - 1, Math.round((clamped / max) * blocks)));
  return { pitch: tightest, blocks, lit };
}

const TONES = {
  danger: ["var(--danger)", "var(--danger-strong)"],
  accent: ["var(--accent)", "var(--accent-strong)"],
} as const;

interface PixelMeterProps {
  value: number;
  max: number;
  /** danger: the boss's HP. accent: progress. */
  tone?: keyof typeof TONES;
  /** Most px it may take. */
  cap?: number;
  /** In px: an even number, so its two tones split on a whole pixel. */
  height?: number;
  className?: string;
}

/** Segmented bar of a video game: blocks on whole pixels, lit ones in two tones. Only a
 *  picture (aria-hidden): the number it shows must be written next to it. */
export function PixelMeter({ value, max, tone = "danger", cap = 152, height = 8, className = "" }: PixelMeterProps) {
  if (max <= 0) return null;
  const { pitch, blocks, lit } = meterLayout(value, max, cap);
  const block = pitch - GAP;
  const [light, dark] = TONES[tone];
  const width = (count: number) => Math.max(0, count * pitch - GAP);
  // Empty slots, and over the lit ones the black gaps that cut the bar into blocks.
  const slots = `repeating-linear-gradient(90deg, var(--border) 0 ${block}px, transparent ${block}px ${pitch}px)`;
  const gaps = `repeating-linear-gradient(90deg, transparent 0 ${block}px, #000000 ${block}px ${pitch}px)`;
  return (
    <span
      aria-hidden="true"
      className={`block shrink-0 ${className}`}
      style={{ width: width(blocks), height, backgroundImage: slots }}
    >
      <span
        className="block h-full"
        style={{ width: width(lit), backgroundImage: `${gaps}, linear-gradient(${light} 0 50%, ${dark} 50% 100%)` }}
      />
    </span>
  );
}
