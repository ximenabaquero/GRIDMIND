import { PixelSprite } from "./PixelSprite";

// Original art. "w" outline, "v" fill, "l" shine.
const HEART = [
  ".ww...ww.",
  "wllw.wvvw",
  "wlvvwvvvw",
  "wvvvvvvvw",
  ".wvvvvvw.",
  "..wvvvw..",
  "...wvw...",
  "....w....",
];
const HEART_PALETTE = { w: "#FFFFFF", v: "#8B5CF6", l: "#C4B5FD" };

/** The small pixel heart of the logo. Decorative. */
export function PixelHeart({ scale = 2, className }: { scale?: number; className?: string }) {
  return <PixelSprite rows={HEART} palette={HEART_PALETTE} scale={scale} className={className} />;
}

/** The name of the app as a game logo: bitmap letters with a white-to-lavender banded
 *  gradient and the pixel heart. Goes inside the page's <h1>. */
export function GridMindLogo() {
  return (
    <span className="flex items-center gap-2">
      <span className="pixel-logo font-pixel text-[2rem] leading-8">GridMind</span>
      <PixelHeart />
    </span>
  );
}
