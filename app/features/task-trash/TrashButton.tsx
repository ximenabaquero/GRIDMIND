"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/app/components/Modal";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { TRASH_HOURS } from "@/app/lib/taskTrash";
import { TrashList } from "./TrashList";
import { forgetTaskTrash, hydrateTaskTrash, refreshTaskTrash, TRASH_KEY, useTaskTrash } from "./trashStore";

const TITLE = "Tareas borradas";
/** How often the list is looked at again while the page is open: a task whose time is
 *  over leaves it, and the time the others have left is told again. */
const REFRESH_MS = 60_000;

/** The header's way back for a task deleted by mistake: a small mark next to the tagline
 *  (a bin and how many it holds) that is only there while there is something to recover,
 *  with its modal. The modal's state lives here, as in ExportButton: nothing else opens it. */
export function TrashButton() {
  const count = useTaskTrash((s) => s.entries.length);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void hydrateTaskTrash();
    const refresh = () => {
      if (document.visibilityState === "visible") refreshTaskTrash();
    };
    // Another tab of this browser deleted or recovered a task.
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith(TRASH_KEY)) refreshTaskTrash();
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("storage", onStorage);
      // The page is gone (signed out): the next account reads its own list.
      forgetTaskTrash();
    };
  }, []);

  const show = () => {
    refreshTaskTrash();
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    // Back to where the user was. With nothing left to recover the button goes too.
    buttonRef.current?.focus();
  };

  // While its modal is open the button stays, even with the list empty: the last task
  // recovered doesn't take the window away with it.
  if (count === 0 && !open) return null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={show}
        data-trash-button
        aria-label={`${TITLE}: ${count}`}
        title={`${TITLE}: se pueden recuperar durante ${TRASH_HOURS} horas`}
        aria-haspopup="dialog"
        // As tall as the tagline's line, so the header keeps its height. What takes the
        // click is larger (its ::after): 40px tall, for a finger.
        className="relative inline-flex h-4 shrink-0 items-center gap-1 text-accent hover:text-text-primary after:absolute after:-inset-x-2 after:-inset-y-3 after:content-['']"
      >
        <PixelIcon name="trash" />
        <span aria-hidden="true" className="text-xs leading-4 font-bold tabular-nums">
          {count}
        </span>
      </button>
      <Modal open={open} onClose={close} title={TITLE}>
        <TrashList />
      </Modal>
    </>
  );
}
