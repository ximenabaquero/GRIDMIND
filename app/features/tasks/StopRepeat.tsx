"use client";
import type { RepeatRule } from "@/app/lib/types";
import { stopRepeat } from "./repeatActions";

/** The question before a task "en bucle" is stopped, with what stopping takes away and
 *  what it leaves. `onClose`: answered no, or stopped. A stop that could not be saved
 *  leaves the question where it is, with its toast. */
export function StopRepeat({ trackId, rule, onClose }: { trackId: string; rule: RepeatRule; onClose: () => void }) {
  return (
    <div
      role="group"
      aria-label={`Detener «${rule.text}»`}
      data-repeat-stop-question
      // Escape answers no, and leaves the window around it open.
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
      className="flex flex-col gap-2 border-2 border-border p-2"
    >
      <p className="break-words text-sm text-text-primary">¿Detener «{rule.text}»?</p>
      <p className="text-xs text-text-secondary">
        Se quitan las que aún no has hecho, de hoy en adelante. Las hechas, las de días pasados y las que tengan
        archivos se quedan.
      </p>
      <div className="flex flex-wrap gap-3 pr-1 pb-1">
        <button
          type="button"
          onClick={async () => {
            if (await stopRepeat(trackId, rule.id)) onClose();
          }}
          className="pixel-btn pixel-btn-sm pixel-btn-danger pixel-brackets"
        >
          Detener
        </button>
        {/* The focus starts on the answer that changes nothing. */}
        <button type="button" autoFocus onClick={onClose} className="pixel-btn pixel-btn-sm pixel-btn-quiet">
          Cancelar
        </button>
      </div>
    </div>
  );
}
