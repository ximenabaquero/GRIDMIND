"use client";
import { useId, useState } from "react";
import type { Track } from "@/app/lib/types";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import {
  AI_APPROACHES,
  DEFAULT_APPROACH,
  MAX_GOAL,
  MAX_INSTRUCTIONS,
  MAX_TRACK_CONTEXT,
  aiSettingsOf,
  isAiApproach,
  type AiAssistSettings,
} from "@/app/lib/aiAssist";

/** What the track's form holds of the help with AI while it is open. */
export interface AiAssistDraft extends AiAssistSettings {
  on: boolean;
}

/** The form's start: what the track says, or everything off and empty for a new one. */
export function aiDraftOf(track?: Pick<Track, "config">): AiAssistDraft {
  if (!track) return { on: false, goal: "", context: "", instructions: "", approach: DEFAULT_APPROACH };
  return { on: track.config.aiAssist?.on === true, ...aiSettingsOf(track) };
}

const labelClass = "text-xs font-bold text-text-secondary";
const fieldClass = "pixel-input bg-black! px-3 py-2 text-sm";

interface AiAssistFieldsProps {
  value: AiAssistDraft;
  onChange: (next: AiAssistDraft) => void;
}

/** "Asistencia con IA" in the form of a track: the switch and, with it on, what goes in the
 *  prompt of every task of the track. All of it optional; the two long texts wait folded
 *  until someone wants them. */
export function AiAssistFields({ value, onChange }: AiAssistFieldsProps) {
  const id = useId();
  // Open from the start when something is written there.
  const [more, setMore] = useState(() => value.context !== "" || value.instructions !== "");
  const set = (change: Partial<AiAssistDraft>) => onChange({ ...value, ...change });
  const hint = AI_APPROACHES.find((approach) => approach.id === value.approach)?.hint;

  return (
    <div data-ai-assist className="pixel-box pixel-box-panel flex flex-col gap-2 p-3">
      <label className="flex cursor-pointer items-center gap-2 pointer-coarse:min-h-10">
        <input
          type="checkbox"
          checked={value.on}
          onChange={(e) => set({ on: e.target.checked })}
          aria-describedby={`${id}-ai`}
          className="pixel-checkbox"
        />
        <span className="text-xs text-accent-soft">Asistencia con IA</span>
      </label>
      <p id={`${id}-ai`} className="text-xs leading-4 text-text-secondary">
        Cada tarea tendrá «Empezar con IA»: arma un prompt para llevar a ChatGPT o a Claude y dar el primer paso.
      </p>

      {value.on && (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-goal`} className={labelClass}>
              Objetivo del track (opcional)
            </label>
            <input
              id={`${id}-goal`}
              type="text"
              value={value.goal}
              maxLength={MAX_GOAL}
              onChange={(e) => set({ goal: e.target.value })}
              placeholder="Para qué es: va en cada prompt…"
              className={fieldClass}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-approach`} className={labelClass}>
              Enfoque predeterminado
            </label>
            <select
              id={`${id}-approach`}
              value={value.approach}
              onChange={(e) => isAiApproach(e.target.value) && set({ approach: e.target.value })}
              aria-describedby={`${id}-approach-hint`}
              className="pixel-input pixel-select h-9 w-full min-w-0 bg-black! pl-2 text-sm pointer-coarse:h-10"
            >
              {AI_APPROACHES.map((approach) => (
                <option key={approach.id} value={approach.id}>
                  {approach.name}
                </option>
              ))}
            </select>
            <p id={`${id}-approach-hint`} className="text-[11px] leading-4 text-text-muted">
              {hint} Se puede cambiar en cada tarea.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setMore(!more)}
            aria-expanded={more}
            aria-controls={`${id}-more`}
            data-ai-more
            className="flex min-h-6 items-center gap-1 self-start py-0.5 text-left text-xs text-accent-soft hover:bg-dim hover:text-text-primary pointer-coarse:min-h-10"
          >
            <PixelIcon name={more ? "arrowDown" : "arrowRight"} />
            Contexto e instrucciones permanentes
          </button>
          {more && (
            <div id={`${id}-more`} className="flex flex-col gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-context`} className={labelClass}>
                  Contexto permanente (opcional)
                </label>
                <textarea
                  id={`${id}-context`}
                  value={value.context}
                  maxLength={MAX_TRACK_CONTEXT}
                  onChange={(e) => set({ context: e.target.value })}
                  rows={2}
                  placeholder="Ej.: proyecto de software en producción."
                  className={`${fieldClass} resize-none leading-5`}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-instructions`} className={labelClass}>
                  Instrucciones para la IA (opcional)
                </label>
                <textarea
                  id={`${id}-instructions`}
                  value={value.instructions}
                  maxLength={MAX_INSTRUCTIONS}
                  onChange={(e) => set({ instructions: e.target.value })}
                  rows={3}
                  placeholder="Ej.: explica los conceptos y no resuelvas los ejercicios."
                  className={`${fieldClass} resize-none leading-5`}
                />
              </div>
              <p className="text-[11px] leading-4 text-text-muted">Van en el prompt de cada tarea de este track.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
