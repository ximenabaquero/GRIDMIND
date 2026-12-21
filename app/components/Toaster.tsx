"use client";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { useToastStore, type Toast } from "@/app/store/toastStore";

const KIND_STYLES: Record<Toast["kind"], { border: string; badge: string; srLabel: string }> = {
  error: { border: "border-red-500/25", badge: "bg-red-500/15 text-red-400", srLabel: "Error: " },
  success: { border: "border-emerald-500/25", badge: "bg-emerald-500/15 text-emerald-400", srLabel: "" },
};

function KindIcon({ kind }: { kind: Toast["kind"] }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" aria-hidden="true">
      {kind === "error" ? (
        <path d="M8 4.5v4M8 11.25v.25" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      ) : (
        <path d="M4 8.5l2.5 2.5L12 5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const styles = KIND_STYLES[toast.kind];
  const extra = toast.grouped.length;
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
      transition={{ type: "spring", stiffness: 400, damping: 32 }}
      className={`pointer-events-auto flex items-start gap-3 rounded-xl border ${styles.border} bg-bg-elevated/95 backdrop-blur-sm pl-3.5 pr-1.5 py-2.5 shadow-2xl shadow-black/50`}
    >
      <span className={`mt-[3px] flex w-5 h-5 shrink-0 items-center justify-center rounded-full ${styles.badge}`}>
        <KindIcon kind={toast.kind} />
      </span>
      <div className="min-w-0 flex-1 py-0.5">
        <p className="text-sm leading-snug text-text-primary">
          <span className="sr-only">{styles.srLabel}</span>
          {toast.message}
        </p>
        {extra > 0 && (
          <p className="mt-0.5 text-xs text-text-muted">
            y {extra} {extra === 1 ? "error" : "errores"} más
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar notificación"
        className="flex w-8 h-8 shrink-0 items-center justify-center rounded-md text-text-muted hover:text-text-primary hover:bg-white/8 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60"
      >
        <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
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
        className="pointer-events-none fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-full sm:max-w-sm z-[60] flex flex-col gap-2"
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
