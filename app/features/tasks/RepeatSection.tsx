"use client";
import { useState } from "react";
import type { Track } from "@/app/lib/types";
import { repeatsOf } from "@/app/lib/repeats";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { RepeatForm } from "./RepeatForm";
import { changeRepeat, startRepeat, stopRepeat } from "./repeatActions";
import { describeDays, WEEKDAYS } from "./repeatLabels";

/** The ✎ and ✕ of each rule: a comfortable size to tap on touch screens. */
const iconButtonClass =
  "shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center hover:bg-dim";

/** The tasks "en bucle" of a track: the ones that come back by themselves every week.
 *  Here they are listed, started, changed and stopped; each day shows its own. */
export function RepeatSection({ track }: { track: Track }) {
  const rules = repeatsOf(track);
  // The rule in the form ("new" for one that doesn't exist yet), and the one being stopped.
  const [editing, setEditing] = useState<string | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);

  return (
    <section aria-label="Tareas en bucle" data-repeats className="pixel-box pixel-box-violet flex flex-col gap-2 p-2.5">
      <h4 className="font-pixel flex items-center gap-2 text-base leading-5 text-accent">
        <PixelIcon name="repeat" />
        En bucle
      </h4>

      {rules.length === 0 && editing === null && (
        <p className="text-xs text-text-secondary">Tareas que vuelven solas cada semana, los días que elijas.</p>
      )}

      {rules.length > 0 && (
        <ul className="flex flex-col gap-1">
          {rules.map((rule) => (
            <li key={rule.id} data-repeat-rule={rule.id}>
              {editing === rule.id ? (
                <RepeatForm
                  // A rule changed somewhere else meanwhile opens the form again with what it is now.
                  key={`${rule.text}/${rule.days.join("")}`}
                  title={`Cambiar «${rule.text}»`}
                  initial={{ text: rule.text, days: rule.days }}
                  onSave={async (draft) => {
                    const ok = await changeRepeat(track.id, rule.id, draft);
                    if (ok) setEditing(null);
                    return ok;
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : stopping === rule.id ? (
                <div
                  role="group"
                  aria-label={`Detener «${rule.text}»`}
                  // Escape answers no, and leaves the window around it open.
                  onKeyDown={(e) => {
                    if (e.key !== "Escape") return;
                    e.stopPropagation();
                    setStopping(null);
                  }}
                  className="flex flex-col gap-2 border-2 border-border p-2"
                >
                  <p className="break-words text-sm text-text-primary">¿Detener «{rule.text}»?</p>
                  <p className="text-xs text-text-secondary">
                    Se quitan las que aún no has hecho, de hoy en adelante. Las hechas, las de días pasados y las que
                    tengan archivos se quedan.
                  </p>
                  <div className="flex flex-wrap gap-3 pr-1 pb-1">
                    <button
                      type="button"
                      onClick={async () => {
                        if (await stopRepeat(track.id, rule.id)) setStopping(null);
                      }}
                      className="pixel-btn pixel-btn-sm pixel-btn-danger pixel-brackets"
                    >
                      Detener
                    </button>
                    {/* The focus starts on the answer that changes nothing. */}
                    <button type="button" autoFocus onClick={() => setStopping(null)} className="pixel-btn pixel-btn-sm pixel-btn-quiet">
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  {/* On a narrow screen the days go under the text, instead of squeezing it. */}
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="min-w-0 break-words text-sm text-accent-soft">{rule.text}</span>
                    <span className="border-2 border-border px-1.5 text-[11px] leading-5 text-text-secondary">
                      {describeDays(rule.days)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStopping(null);
                      setEditing(rule.id);
                    }}
                    aria-label={`Cambiar la tarea en bucle «${rule.text}»`}
                    className={`${iconButtonClass} text-text-muted hover:text-text-primary`}
                  >
                    <PixelIcon name="pencil" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(null);
                      setStopping(rule.id);
                    }}
                    aria-label={`Detener la tarea en bucle «${rule.text}»`}
                    className={`${iconButtonClass} text-text-muted hover:text-danger`}
                  >
                    <PixelIcon name="close" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing === "new" ? (
        <RepeatForm
          title="Nueva tarea en bucle"
          initial={{ text: "", days: WEEKDAYS }}
          onSave={async (draft) => {
            const ok = await startRepeat(track, draft);
            if (ok) setEditing(null);
            return ok;
          }}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setStopping(null);
            setEditing("new");
          }}
          className="self-start py-1 pointer-coarse:min-h-10 text-xs text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
        >
          + tarea en bucle
        </button>
      )}
    </section>
  );
}
