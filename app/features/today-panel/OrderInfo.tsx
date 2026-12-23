"use client";
import { useEffect, useId, useRef, useState } from "react";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

/** What pressing "Ordenar día con Claude" sends out of GridMind. */
export const ORDER_PRIVACY = "Envía a Claude (Anthropic) el texto de tus tareas sin marcar y el nombre de su track.";

// "peek": shown while the mouse or the keyboard's focus is on the button.
// "pinned": shown until it is dismissed (a click or a tap opened it).
type Shown = "closed" | "peek" | "pinned";

/** How long the note waits for the mouse to come back before it closes: the time to go
 *  from the "i" to the note across whatever is between them. */
const LEAVE_DELAY_MS = 300;

interface OrderInfoProps {
  /** The id of the sentence, so the order button can be described by it. */
  textId: string;
  /** Whether the sentence is what the next press of the order button does: it is then the
   *  panel's `data-order-hint`. */
  current: boolean;
}

/** A small "i" next to the order button that tells what is sent to Claude, in a note under
 *  the button's row (which must be `relative`). The note opens with the mouse over the "i"
 *  (and stays while the mouse is over the note), with the keyboard's focus, and with a click
 *  or a tap; Escape, a press anywhere else or a second press close it. The sentence is
 *  always in the page, so it can describe the order button whether the note is open or not. */
export function OrderInfo({ textId, current }: OrderInfoProps) {
  const [shown, setShown] = useState<Shown>("closed");
  const wrapRef = useRef<HTMLSpanElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteId = useId();
  const open = shown !== "closed";

  const forgetLeave = () => {
    if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
  };
  useEffect(() => forgetLeave, []);

  useEffect(() => {
    if (!open) return;
    // The row can be at the bottom edge of the side column, which scrolls by itself, or of the
    // screen: the note opens under it, so it is brought into view (nothing moves if it already is).
    noteRef.current?.scrollIntoView({ block: "nearest" });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShown("closed");
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrapRef.current?.contains(e.target)) setShown("closed");
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    // The note is inside this: the mouse is still "in" while it is over the note.
    <span
      ref={wrapRef}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        forgetLeave();
        setShown((now) => (now === "closed" ? "peek" : now));
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        forgetLeave();
        leaveTimer.current = setTimeout(() => setShown((now) => (now === "peek" ? "closed" : now)), LEAVE_DELAY_MS);
      }}
      // On a touch screen the button is bigger than its room (see below): the margin keeps it
      // a finger's slip away from the order button.
      className="-mb-1 flex shrink-0 items-center self-stretch pb-1 pointer-coarse:ml-2"
    >
      <button
        type="button"
        aria-label="Qué se envía a Claude"
        aria-expanded={open}
        aria-controls={noteId}
        onFocus={(e) => {
          // Only the keyboard's focus: a click or a tap opens it by itself.
          if (e.currentTarget.matches(":focus-visible")) setShown((now) => (now === "closed" ? "peek" : now));
        }}
        onBlur={(e) => {
          // Pinned, it stays while its text is clicked (to select it); not when the focus moves on.
          if (e.relatedTarget) setShown("closed");
          else setShown((now) => (now === "peek" ? "closed" : now));
        }}
        onClick={(e) => {
          // A mouse click over a note that the mouse itself opened keeps it; the keyboard closes it.
          const byMouse = e.detail > 0;
          setShown((now) => (now === "closed" || (now === "peek" && byMouse) ? "pinned" : "closed"));
        }}
        // On a touch screen it is 40px to tap, and takes the room of its drawing.
        className={`flex size-7 items-center justify-center hover:text-text-primary pointer-coarse:-m-1.5 pointer-coarse:size-10 ${
          open ? "text-text-primary" : "text-text-secondary"
        }`}
      >
        <PixelIcon name="info" />
      </button>
      <div
        ref={noteRef}
        id={noteId}
        role="note"
        hidden={!open}
        className="pixel-box pixel-box-white absolute inset-x-0 top-full z-20 scroll-mb-2 px-3 py-2"
      >
        <p id={textId} data-order-hint={current ? "ask" : undefined} className="text-xs leading-4 text-text-primary">
          {ORDER_PRIVACY}
        </p>
      </div>
    </span>
  );
}
