"use client";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, steps, useDragControls } from "framer-motion";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  /** A picture before the title (a track's icon, a tile). Decorative. */
  titleIcon?: React.ReactNode;
  /** From `sm` up, half as wide again (672px, not 448): for a form that lays its fields in
   *  two columns to fit a short window. On a phone every modal is as wide as the screen. */
  wide?: boolean;
  /** It opens over another modal ("Empezar con IA" over the window of a track): drawn above
   *  the ones that don't say so, and still under the toasts. */
  above?: boolean;
}

// Where the modal around draws its footer. `undefined`: there is no modal around (a panel
// shown by itself); null: there is one, and its footer isn't on the page yet.
const FooterSlot = createContext<HTMLElement | null | undefined>(undefined);

/** The actions of a modal that stay in sight while its content scrolls. They are drawn under
 *  the scrolling part, not over it: nothing passes behind them, and a field that takes the
 *  focus is never left hidden under them. Used inside the modal's content, wherever the
 *  state they need lives. Without a modal around, they come right where they are written. */
export function ModalFooter({ children }: { children: React.ReactNode }) {
  const slot = useContext(FooterSlot);
  if (slot === undefined) return <>{children}</>;
  return slot ? createPortal(children, slot) : null;
}

/** A modal that is open. `above`: it is drawn over the ones that don't say so. */
export interface OpenModal {
  id: string;
  above: boolean;
}

/** The modals that are open, the oldest first. With one over another, the keys (Escape, Tab)
 *  and the focus are for the one on top alone: the one under it waits as it was. */
const openModals: OpenModal[] = [];

/** Whether the modal `id` is the one on top: the newest of those drawn above the rest or,
 *  with none of those, the newest. One that opens later under an `above` one (a result that
 *  arrives by itself) is not: it is behind, where nobody sees it. */
export function isTopModal(id: string, open: readonly OpenModal[] = openModals): boolean {
  let top: OpenModal | undefined;
  for (const modal of open) if (modal.above || !top?.above) top = modal;
  return top?.id === id;
}

/** The key presses a modal has already answered. */
const answeredKeys = new WeakSet<object>();

/** Takes a key press for one modal; false when another one took it before. One Escape
 *  closes one modal: closing the one on top leaves the next one on top at once, before its
 *  own listener has heard that same press. */
export function claimKey(event: object, answered: WeakSet<object> = answeredKeys): boolean {
  if (answered.has(event)) return false;
  answered.add(event);
  return true;
}

/** Whether `field` is a text field with something typed that closing the modal would lose:
 *  not empty, and not what it had when it was first focused (`initialValue`). */
export function hasUnsavedText(
  field: { type?: string; value?: string },
  initialValue: string = ""
): boolean {
  const { type = "", value = "" } = field;
  return ["text", "number", "textarea"].includes(type) && value.trim() !== "" && value !== initialValue;
}

/** Entry and exit in three hard frames, as a menu of a 16-bit game opens: no spring, no blur. */
const RETRO = { duration: 0.12, ease: steps(3) };

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Content can be made inert (e.g. ActivityModal's close confirmation): skip it.
function getFocusables(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.closest("[inert]")
  );
}

export function Modal({ open, onClose, children, title, titleIcon, wide = false, above = false }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const titleId = useId();
  const [footer, setFooter] = useState<HTMLElement | null>(null);

  // Its place among the open ones. Only `open` moves it: a new onClose must not put a modal
  // that is under another back on top.
  useEffect(() => {
    if (!open) return;
    const entry: OpenModal = { id: titleId, above };
    openModals.push(entry);
    return () => {
      const at = openModals.lastIndexOf(entry);
      if (at !== -1) openModals.splice(at, 1);
    };
  }, [open, titleId, above]);

  // Focus the first focusable element when the modal opens. Only then: a new onClose (an
  // inline function of the parent) must not take the focus from what the user is typing.
  // And only on top: one that opens behind another must not take it from the one in sight.
  useEffect(() => {
    if (open && panelRef.current && isTopModal(titleId)) getFocusables(panelRef.current)[0]?.focus();
  }, [open, titleId]);

  // The value each text field had when it was first focused (see hasUnsavedText).
  const initialValues = useRef(new WeakMap<EventTarget, string>());
  useEffect(() => {
    if (!open) return;
    const onFocusIn = (e: FocusEvent) => {
      const field = e.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
      if (!initialValues.current.has(field)) initialValues.current.set(field, field.value);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [open]);

  // Close on Escape + focus trap
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (!isTopModal(titleId)) return;
      if (e.key === "Escape") {
        if (e.isComposing) return; // it cancels the input method's text, nothing else
        // Every modal listens by itself, and the one under this one is on top as soon as
        // this one closes: the press it answers is taken, so it closes this one alone.
        if (!claimKey(e)) return;
        // With unsaved text, the first Escape only leaves the field (the text stays) and
        // the second one closes.
        const field = e.target;
        if (
          (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
          hasUnsavedText(field, initialValues.current.get(field))
        ) {
          field.blur();
          return;
        }
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const p = panelRef.current;
      if (!p) return;
      const focusables = getFocusables(p);
      if (focusables.length === 0) { e.preventDefault(); return; }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      // The focus is outside (what had it was taken off the screen): Tab brings it back in,
      // instead of walking through the page behind the window.
      if (!p.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose, titleId]);

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={RETRO}
            onClick={onClose}
            className={`pixel-dither fixed inset-0 ${above ? "z-[52]" : "z-40"}`}
          />

          {/* Panel */}
          <motion.div
            key="panel"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={RETRO}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0, bottom: 0.4 }}
            dragSnapToOrigin
            dragMomentum={false}
            onDragEnd={(_, info) => { if (info.offset.y > 80) onClose(); }}
            className={`fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 flex flex-col max-h-[90dvh] ${
              above ? "z-[54]" : "z-50"
            } ${
              // The wide one keeps the phone's 16px from the edges of a window narrower than it.
              wide ? "sm:w-[calc(100%-2rem)] sm:max-w-2xl" : "sm:w-full sm:max-w-md"
            }`}
          >
            {/* Swipe-down handle — mobile only, initiates drag */}
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="shrink-0 flex justify-center pb-1.5 sm:hidden touch-none cursor-grab active:cursor-grabbing"
            >
              <div className="w-8 h-1 bg-text-secondary" />
            </div>
            {/* The title and ✕ stay put; on a short screen only the content scrolls.
                The frame takes 10px: with the 12px of padding, content sits 22px from the edge. */}
            <div className="pixel-border-duo flex flex-col min-h-0">
              {title && (
                <div className="shrink-0 flex items-center justify-between gap-2 px-3 pt-2 pb-3">
                  <h3 id={titleId} className="font-pixel flex min-w-0 items-center gap-2 text-base leading-5 text-text-primary">
                    {titleIcon}
                    <span className="min-w-0 break-words">{title}</span>
                  </h3>
                  {/* The same in every modal: the ✕ alone, 40px to tap. The modal opens with the
                      focus here, so its focus mark is a quiet one (see pixel-close), not the
                      white box of the other controls. */}
                  <button
                    onClick={onClose}
                    aria-label="Cerrar"
                    className="pixel-close flex size-10 shrink-0 items-center justify-center text-text-secondary hover:bg-dim hover:text-text-primary"
                  >
                    <PixelIcon name="close" />
                  </button>
                </div>
              )}
              <div className={`min-h-0 overflow-x-hidden overflow-y-auto px-3 pb-3 ${title ? "" : "pt-3"}`}>
                <FooterSlot.Provider value={footer}>{children}</FooterSlot.Provider>
              </div>
              {/* What the content puts in <ModalFooter>; nothing of it shows while it is empty. */}
              <div ref={setFooter} data-modal-footer className="shrink-0 border-t-2 border-border px-3 pt-3 pb-3 empty:hidden" />
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
