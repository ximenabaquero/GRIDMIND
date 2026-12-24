import { create } from "zustand";
import { nanoid } from "@/app/lib/nanoid";

// Lightweight toast notifications. No React in here: stores, hooks and event
// handlers all call `toast.error("…")` / `toast.success("…")`, and the
// <Toaster /> mounted in the root layout renders whatever is in this store.
//
// Anti-spam rules, so several calls failing together don't bury the screen:
//  - a message that is already on screen (same kind) is not shown twice: the
//    visible toast just restarts its timer;
//  - a different error raised less than GROUP_WINDOW_MS after the last error
//    toast is grouped into it ("y 1 error más") instead of stacking a new one;
//  - at most MAX_TOASTS on screen: the oldest one goes first.

export type ToastKind = "error" | "success";

export interface Toast {
  id: string;
  kind: ToastKind;
  /** Short, human message. Never a raw error or JSON: log those with console.error. */
  message: string;
  /** Other, distinct error messages grouped into this toast. */
  grouped: string[];
  /** Auto-dismiss delay in ms. */
  duration: number;
  /** Last time this toast was raised (created, repeated or grouped into). */
  raisedAt: number;
  /** Something the user can do about what the toast says ("Deshacer"). */
  action?: ToastAction;
}

export interface ToastAction {
  /** What its button says. */
  label: string;
  /** Runs once, when the button is pressed: the toast goes away with it. */
  run: () => void;
}

export interface ToastOptions {
  /** Auto-dismiss delay in ms. Defaults: errors 5 s, successes 4 s. */
  duration?: number;
  /** A button inside the toast. Raising the same message again replaces it with the new one. */
  action?: ToastAction;
}

interface ToastState {
  toasts: Toast[];
  /** Shows a toast and returns its id (the id of the visible toast it merged into, if any). */
  addToast: (kind: ToastKind, message: string, options?: ToastOptions) => string;
  dismissToast: (id: string) => void;
}

export const MAX_TOASTS = 3;
export const GROUP_WINDOW_MS = 2000;
const DEFAULT_DURATION: Record<ToastKind, number> = { error: 5000, success: 4000 };

const timers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(id: string): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
}

function startTimer(id: string, duration: number): void {
  clearTimer(id);
  timers.set(id, setTimeout(() => useToastStore.getState().dismissToast(id), duration));
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],

  addToast: (kind, message, options) => {
    const now = Date.now();
    const duration = options?.duration ?? DEFAULT_DURATION[kind];
    const { toasts } = get();

    const repeated = toasts.find(
      (t) => t.kind === kind && (t.message === message || t.grouped.includes(message))
    );
    const target =
      repeated ??
      (kind === "error"
        ? [...toasts].reverse().find((t) => t.kind === "error" && now - t.raisedAt < GROUP_WINDOW_MS)
        : undefined);

    if (target) {
      const updated: Toast = {
        ...target,
        grouped: repeated ? target.grouped : [...target.grouped, message],
        duration: Math.max(target.duration, duration),
        raisedAt: now,
        action: (repeated && options?.action) || target.action,
      };
      set({ toasts: toasts.map((t) => (t.id === target.id ? updated : t)) });
      startTimer(target.id, updated.duration);
      return target.id;
    }

    const created: Toast = { id: nanoid(), kind, message, grouped: [], duration, raisedAt: now, action: options?.action };
    const next = [...toasts, created];
    const overflow = Math.max(0, next.length - MAX_TOASTS);
    for (const dropped of next.slice(0, overflow)) clearTimer(dropped.id);
    set({ toasts: next.slice(overflow) });
    startTimer(created.id, duration);
    return created.id;
  },

  dismissToast: (id) => {
    clearTimer(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));

export const addToast: ToastState["addToast"] = (kind, message, options) =>
  useToastStore.getState().addToast(kind, message, options);

export const dismissToast = (id: string): void => useToastStore.getState().dismissToast(id);

/** `toast.error("No se pudo…")` / `toast.success("…")` from anywhere: stores, hooks, handlers. */
export const toast = {
  error: (message: string, options?: ToastOptions) => addToast("error", message, options),
  success: (message: string, options?: ToastOptions) => addToast("success", message, options),
  dismiss: dismissToast,
};
