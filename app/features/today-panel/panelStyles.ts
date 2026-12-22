// Looks shared by the parts of the panel.

export const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60";

/** The small buttons of a task: a comfortable size to tap on touch screens. */
export const iconButtonClass = `shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center rounded text-xs transition-colors ${focusRing}`;

/** "Hoy", "Mañana". */
export const moveButtonClass = `shrink-0 h-7 pointer-coarse:h-10 px-2.5 rounded-md text-[11px] font-semibold bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/25 hover:border-violet-500/40 transition-colors ${focusRing}`;

export const inputClass =
  "min-w-0 flex-1 rounded-md border border-border bg-bg-elevated text-sm text-text-primary placeholder:text-text-muted outline-none transition-colors focus:border-violet-500";

/** The main button of a card. */
export const primaryButtonClass = `rounded-lg border border-violet-500/30 bg-violet-500/20 text-xs font-semibold text-violet-300 transition-colors hover:border-violet-500/50 hover:bg-violet-500/30 disabled:opacity-50 disabled:hover:border-violet-500/30 disabled:hover:bg-violet-500/20 ${focusRing}`;

/** A card of the side column. On a phone the whole panel is one card already. */
export const desktopCardClass = "lg:rounded-xl lg:border lg:border-border lg:bg-bg-surface lg:p-3";

export const sectionTitleClass = "text-[11px] font-semibold uppercase tracking-widest text-text-muted";
