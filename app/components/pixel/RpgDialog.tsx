import type { ReactNode } from "react";
import { PixelIcon } from "./PixelIcon";

interface RpgDialogProps {
  /** The line said. The "*" before it is added here, as decoration. */
  children: ReactNode;
  /** The blinking ▼ of "there is more", bottom right. */
  arrow?: boolean;
  className?: string;
}

/** RPG dialog box: double white frame, a monospace line that starts with "*", and a blinking ▼. */
export function RpgDialog({ children, arrow = true, className = "" }: RpgDialogProps) {
  return (
    <div className={`pixel-border relative px-2 py-1.5 ${className}`}>
      <p className={`flex gap-2 text-sm leading-6 text-text-primary ${arrow ? "pr-5" : ""}`}>
        <span aria-hidden="true" className="shrink-0 text-accent">*</span>
        <span className="min-w-0 break-words">{children}</span>
      </p>
      {arrow && <PixelIcon name="arrowDown" className="pixel-blink absolute right-1 bottom-0.5 text-text-primary" />}
    </div>
  );
}
