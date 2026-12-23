import type { ButtonHTMLAttributes, Ref } from "react";

export type PixelButtonVariant = "primary" | "secondary" | "quiet" | "danger" | "ghost";

const VARIANT_CLASS: Record<PixelButtonVariant, string> = {
  primary: "pixel-btn-primary",
  secondary: "",
  quiet: "pixel-btn-quiet",
  danger: "pixel-btn-danger",
  ghost: "pixel-btn-ghost",
};

interface PixelButtonStyle {
  /** primary: the main action. secondary: the rest. quiet: a minor option. danger: it drops
   *  something. ghost: the words alone, without a frame. */
  variant?: PixelButtonVariant;
  size?: "md" | "sm";
  /** Decorative "[ ]" around the label (not part of the accessible name). */
  brackets?: boolean;
  /** For a label that may take several lines: the brackets flow with the text. */
  wrap?: boolean;
}

/** The classes of a pixel button, for an element that isn't a <button> (a file <label>, a
 *  motion.button). */
export function pixelButtonClass({ variant = "secondary", size = "md", brackets = true, wrap = false }: PixelButtonStyle = {}): string {
  return ["pixel-btn", VARIANT_CLASS[variant], size === "sm" ? "pixel-btn-sm" : "", brackets ? "pixel-brackets" : "", wrap ? "pixel-btn-wrap" : ""]
    .filter(Boolean)
    .join(" ");
}

interface PixelButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, PixelButtonStyle {
  ref?: Ref<HTMLButtonElement>;
}

/** Menu button of the pixel kit: "[ LABEL ]" in the bitmap face, with a stepped shadow it sinks into when pressed. */
export function PixelButton({ variant, size, brackets, wrap, className = "", type = "button", ...props }: PixelButtonProps) {
  return <button type={type} {...props} className={`${pixelButtonClass({ variant, size, brackets, wrap })} ${className}`} />;
}
