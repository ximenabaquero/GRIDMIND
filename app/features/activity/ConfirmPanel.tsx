"use client";
import { useId, useLayoutEffect, useRef, type ReactNode, type Ref, type RefObject } from "react";

interface ConfirmAction {
  label: string;
  onClick: () => void;
}

interface ConfirmPanelProps {
  title: ReactNode;
  description: ReactNode;
  /** The recommended answer: first and widest. */
  primary: ConfirmAction;
  /** The main answer's button: receives focus (useConfirmFocus). */
  primaryRef?: Ref<HTMLButtonElement>;
  /** The other answer; "danger" when it drops something. */
  secondary: ConfirmAction & { tone?: "danger" | "neutral" };
  /** Back out of the question. */
  cancel: ConfirmAction;
}

const buttonClass = "w-full px-4 py-2 rounded-md font-medium text-sm whitespace-nowrap transition-colors";

/** A question the activity modal asks in place of its actions (closing a
 *  session, completing with unchecked items). Buttons by weight: the
 *  recommended answer first and widest; below it, the other answer and going
 *  back. On a phone they stack in that order; from `sm` the last two share a
 *  row. (The three don't fit in one row at the modal's width without cutting
 *  the labels, and wrapping leaves the last one alone on a second line.) */
export function ConfirmPanel({ title, description, primary, primaryRef, secondary, cancel }: ConfirmPanelProps) {
  const id = useId();
  return (
    <div
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      className="flex flex-col gap-3 rounded-md border border-violet-500/25 bg-violet-500/5 p-3"
    >
      <div className="flex flex-col gap-1">
        <p id={`${id}-title`} className="text-sm font-medium text-text-primary">
          {title}
        </p>
        <p id={`${id}-desc`} className="text-xs text-text-muted">
          {description}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          ref={primaryRef}
          onClick={primary.onClick}
          className={`${buttonClass} sm:col-span-2 bg-violet-500 text-white hover:bg-violet-600`}
        >
          {primary.label}
        </button>
        <button
          onClick={secondary.onClick}
          className={`${buttonClass} ${
            secondary.tone === "danger"
              ? "bg-red-500/10 text-red-400 hover:bg-red-500/20"
              : "bg-white/5 text-text-primary hover:bg-white/10"
          }`}
        >
          {secondary.label}
        </button>
        <button onClick={cancel.onClick} className={`${buttonClass} bg-white/5 text-text-muted hover:bg-white/10`}>
          {cancel.label}
        </button>
      </div>
    </div>
  );
}

/** Focus while a ConfirmPanel is shown: it moves to the panel's main answer
 *  (the rest of the content is inert), and backing out returns it to where it
 *  was; if that element is gone (the actions the panel replaced), to
 *  `returnRef`, or else to the first control of `contentRef`. Layout effect:
 *  runs before the browser drops focus from the now-inert content. */
export function useConfirmFocus(
  open: boolean,
  primaryRef: RefObject<HTMLButtonElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  returnRef?: RefObject<HTMLElement | null>
) {
  const focusBeforeRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useLayoutEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      focusBeforeRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
      primaryRef.current?.focus();
    } else if (!open && wasOpenRef.current) {
      const previous = focusBeforeRef.current;
      if (previous?.isConnected) previous.focus();
      else if (returnRef?.current?.isConnected) returnRef.current.focus();
      else contentRef.current?.querySelector<HTMLElement>("button:not([disabled]), input, textarea")?.focus();
      focusBeforeRef.current = null;
    }
    wasOpenRef.current = open;
  }, [open, primaryRef, contentRef, returnRef]);
}
