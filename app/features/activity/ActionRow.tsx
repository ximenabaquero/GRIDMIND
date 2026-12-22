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

const variantClass: Record<NonNullable<ActionSpec["variant"]>, string> = {
  primary: "flex-1 bg-violet-500 text-white hover:bg-violet-600",
  success: "flex-1 bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30",
  secondary: "only:flex-1 bg-white/5 text-text-muted hover:bg-white/10",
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
    <div className="flex gap-2">
      {actions
        .filter((action): action is ActionSpec => action !== false)
        .map(({ key, label, onClick, variant = "primary", disabled, ref }, index) => (
          <button
            key={`${phase}:${key ?? index}`}
            ref={ref}
            onClick={onClick}
            disabled={disabled}
            className={`px-4 py-2 rounded-md font-medium text-sm whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${variantClass[variant]}`}
          >
            {label}
          </button>
        ))}
    </div>
  );
}
