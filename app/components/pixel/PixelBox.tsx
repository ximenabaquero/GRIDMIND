import type { HTMLAttributes } from "react";

const FRAME_CLASS = {
  white: "pixel-border",
  duo: "pixel-border-duo",
  lavender: "pixel-border-lavender",
} as const;

interface PixelBoxProps extends HTMLAttributes<HTMLDivElement> {
  /** white: the RPG dialog frame. duo: white with a lavender inner line (modals).
   *  lavender: lavender and dark violet (quieter panels). */
  tone?: keyof typeof FRAME_CLASS;
}

/** Black panel with the double pixel frame and cut corners. */
export function PixelBox({ tone = "white", className = "", ...props }: PixelBoxProps) {
  return <div {...props} className={`${FRAME_CLASS[tone]} ${className}`} />;
}
