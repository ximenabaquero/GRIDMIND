"use client";
import type { Ref } from "react";

export interface ActionSpec {
  /** For an action whose position changes within the phase: its button stays the same one. */
  key?: string;
  label: string;
  onClick: () => void;
  /** primary: the main action (takes the free width); secondary: the rest;
   *  success: the main action once saved. */
  variant?: "primary" | "secondary" | "success";
  disabled?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

// The main action grows twice as much as the rest; a button that doesn't fit next to the
// others takes its own line, and a label too long for the line wraps inside its button.
const variantClass: Record<NonNullable<ActionSpec["variant"]>, string> = {
  primary: "flex-[2_1_auto] pixel-btn-primary",
  success: "flex-[2_1_auto] pixel-btn-selected",
  secondary: "flex-[1_1_auto] pixel-btn-quiet",
};

interface ActionRowProps {
  /** The phase the actions belong to: its buttons are new elements, so a
   *  key press meant for one phase never lands on the next one's. Within a
   *  phase they stay the same (focus survives "Guardando…"). */
  phase: string;
  /** `false` entries (actions that don't apply) are skipped. */
  actions: (ActionSpec | false)[];
}

/** The action buttons at the bottom of the activity modal, main action first. */
export function ActionRow({ phase, actions }: ActionRowProps) {
  return (
    <div className="flex flex-wrap gap-3 pr-1 pb-1">
      {actions
        .filter((action): action is ActionSpec => action !== false)
        .map(({ key, label, onClick, variant = "primary", disabled, ref }, index) => (
          <button
            key={`${phase}:${key ?? index}`}
            ref={ref}
            onClick={onClick}
            disabled={disabled}
            className={`pixel-btn pixel-brackets ${variantClass[variant]}`}
          >
            {label}
          </button>
        ))}
    </div>
  );
}
