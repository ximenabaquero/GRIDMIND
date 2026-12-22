"use client";
import { useEffect, useId, useRef } from "react";
import { motion, AnimatePresence, useDragControls } from "framer-motion";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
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

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Content can be made inert (e.g. ActivityModal's close confirmation): skip it.
function getFocusables(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.closest("[inert]")
  );
}

export function Modal({ open, onClose, children, title }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const titleId = useId();

  // Focus the first focusable element when the modal opens. Only then: a new onClose (an
  // inline function of the parent) must not take the focus from what the user is typing.
  useEffect(() => {
    if (open && panelRef.current) getFocusables(panelRef.current)[0]?.focus();
  }, [open]);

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
      if (e.key === "Escape") {
        if (e.isComposing) return; // it cancels the input method's text, nothing else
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
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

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
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
          />

          {/* Panel */}
          <motion.div
            key="panel"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 400, damping: 32 }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0, bottom: 0.4 }}
            dragSnapToOrigin
            dragMomentum={false}
            onDragEnd={(_, info) => { if (info.offset.y > 80) onClose(); }}
            className="fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-md z-50 flex flex-col max-h-[90dvh]"
          >
            {/* Swipe-down handle pill — mobile only, initiates drag */}
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="shrink-0 flex justify-center pb-1 sm:hidden touch-none cursor-grab active:cursor-grabbing"
            >
              <div className="w-8 h-1 rounded-full bg-white/25" />
            </div>
            {/* The title and ✕ stay put; on a short screen only the content scrolls. */}
            <div className="flex flex-col min-h-0 bg-bg-surface border border-border rounded-xl shadow-2xl overflow-hidden">
              {title && (
                <div className="shrink-0 flex items-center justify-between gap-2 px-5 pt-5 pb-4">
                  <h3 id={titleId} className="min-w-0 font-semibold text-text-primary">{title}</h3>
                  <button
                    onClick={onClose}
                    aria-label="Cerrar"
                    className="shrink-0 p-1 rounded-md hover:bg-white/8 text-text-muted hover:text-text-primary transition-colors"
                  >
                    <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4">
                      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
              )}
              <div className={`min-h-0 overflow-x-hidden overflow-y-auto px-5 pb-5 ${title ? "" : "pt-5"}`}>
                {children}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
