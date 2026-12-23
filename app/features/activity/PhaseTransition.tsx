"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { PHASE_TRANSITION_MS } from "./activityLogic";

interface PhaseTransitionProps {
  /** The phase on screen: its content fades in when this changes. */
  phase: string;
  className?: string;
  children: ReactNode;
}

/** Brings the modal's content in, in three hard frames, when its phase changes (not on first render:
 *  the modal panel has its own entrance). There is no exit animation, so the
 *  new phase replaces the old one at once.
 *  It runs on the Web Animations API with the default fill ("none"): the
 *  element's own style is always full opacity, and the animation only
 *  overlays it for its duration. Skipped, cancelled by a quick succession of
 *  phases, or under fake JS clocks (which don't drive the browser's animation
 *  timeline), the content is simply shown. Off under prefers-reduced-motion. */
export function PhaseTransition({ phase, className, children }: PhaseTransitionProps) {
  const ref = useRef<HTMLDivElement>(null);
  const shownPhase = useRef(phase);

  useLayoutEffect(() => {
    if (shownPhase.current === phase) return;
    shownPhase.current = phase;
    const el = ref.current;
    if (!el || typeof el.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const animation = el.animate(
      [
        { opacity: 0, transform: "translateY(4px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: PHASE_TRANSITION_MS, easing: "steps(3, end)" }
    );
    return () => animation.cancel();
  }, [phase]);

  return (
    <div ref={ref} data-phase={phase} className={className}>
      {children}
    </div>
  );
}
