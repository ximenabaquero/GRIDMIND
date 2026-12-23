// Looks shared by the parts of the panel, all from the pixel kit (app/globals.css).

// On a touch screen the small buttons of a task are 40px to tap, but only as tall on the
// page as what they draw: the rest is a transparent edge, above and below, that reaches
// into the space around the line (nothing else to tap is there).

/** The small buttons of a task's line of actions (edit, delete, save, cancel). */
export const iconButtonClass =
  "flex size-6 shrink-0 items-center justify-center pointer-coarse:-my-1.5 pointer-coarse:size-10 pointer-coarse:border-y-[6px] pointer-coarse:border-transparent pointer-coarse:bg-clip-padding";

/** The "[ ]" of a task, next to its 32px icon. */
export const checkButtonClass =
  "flex size-6 shrink-0 items-center justify-center pointer-coarse:-my-1 pointer-coarse:size-10 pointer-coarse:border-y-4 pointer-coarse:border-transparent pointer-coarse:bg-clip-padding";

/** "Hoy", "Mañana": a small menu button in the body face, without the shadow of the big
 *  ones. Each one sets its width, in whole pixels (the letters of this face don't add up to one). */
export const moveButtonClass =
  "pixel-btn pixel-btn-quiet h-6 min-h-0 shrink-0 p-0 font-sans text-[11px] leading-none font-bold [--btn-shadow:transparent] pointer-coarse:-my-1.5 pointer-coarse:h-10 pointer-coarse:border-y-[6px] pointer-coarse:border-transparent";

/** A small button whose label is too long for the bitmap face: the same frame, in the body
 *  face. It may take two lines. */
export const smallButtonClass =
  "pixel-btn pixel-btn-quiet min-h-7 shrink-0 px-2 font-sans text-[11px] leading-3 font-bold [--btn-shadow:transparent] pointer-coarse:h-10";

export const inputClass = "pixel-input min-w-0 flex-1";

/** A title of the panel ("Hoy", "Pendientes"), in the bitmap face. */
export const sectionTitleClass = "font-pixel text-base leading-5 text-text-primary";

/** What goes next to a title, in small print. */
export const titleNoteClass = "text-[11px] leading-4 text-text-muted";
