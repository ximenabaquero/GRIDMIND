"use client";
import { AnimatePresence, MotionConfig, motion, steps } from "framer-motion";
import { PixelIcon, type PixelIconName } from "@/app/components/pixel/PixelIcon";
import { useToastStore, type Toast } from "@/app/store/toastStore";

const KIND_STYLES: Record<Toast["kind"], { box: string; badge: string; icon: PixelIconName; srLabel: string }> = {
  error: { box: "pixel-box-danger", badge: "bg-danger text-black", icon: "bang", srLabel: "Error: " },
  success: { box: "pixel-box-lavender", badge: "bg-accent text-black", icon: "check", srLabel: "" },
};

/** In and out in three hard frames (also the slide when another toast leaves). */
const RETRO = { duration: 0.12, ease: steps(3) };

/** One toast: its message, the button of what can be done about it (if any) and its ✕. */
export function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const styles = KIND_STYLES[toast.kind];
  const extra = toast.grouped.length;
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={RETRO}
      className={`pixel-box pixel-box-panel ${styles.box} pointer-events-auto flex items-start gap-3 pl-3 pr-1.5 py-2.5 shadow-[4px_4px_0_0_#000000]`}
    >
      <span aria-hidden="true" className={`mt-0.5 flex size-6 shrink-0 items-center justify-center ${styles.badge}`}>
        <PixelIcon name={styles.icon} />
      </span>
      <div className="min-w-0 flex-1 py-0.5">
        <p className="text-sm leading-snug text-text-primary break-words">
          <span className="sr-only">{styles.srLabel}</span>
          {toast.message}
        </p>
        {extra > 0 && (
          <p className="mt-0.5 text-xs text-text-muted">
            y {extra} {extra === 1 ? "error" : "errores"} más
          </p>
        )}
      </div>
      {toast.action && (
        <button
          type="button"
          data-toast-action
          onClick={() => {
            toast.action?.run();
            onDismiss();
          }}
          className="pixel-btn pixel-btn-sm mr-1.5 mb-1 shrink-0 self-center"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar notificación"
        className="flex size-8 shrink-0 items-center justify-center text-text-secondary hover:bg-dim hover:text-text-primary pointer-coarse:size-10"
      >
        <PixelIcon name="close" />
      </button>
    </motion.div>
  );
}

/** Renders the toasts of `toastStore`. Mounted once, in the root layout, outside AuthGate
 *  so errors can show on any screen. The live region is always in the DOM (empty on the
 *  server and on first paint, so hydration matches) and screen readers announce each
 *  toast as it is added. Above modals (z-50); on mobile it clears the home indicator. */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  return (
    <MotionConfig reducedMotion="user">
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(1rem+var(--tabs-h,0px)+env(safe-area-inset-bottom))] sm:inset-x-auto sm:right-6 sm:bottom-[calc(1.5rem+var(--tabs-h,0px))] sm:w-full sm:max-w-sm z-[60] flex flex-col gap-2"
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <ToastItem key={t.id} toast={t} onDismiss={() => dismissToast(t.id)} />
          ))}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
