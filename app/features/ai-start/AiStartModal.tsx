"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { TaskAiNotes } from "@/app/lib/types";
import { Modal, ModalFooter } from "@/app/components/Modal";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";
import {
  AI_APPROACHES,
  MAX_MINUTES,
  MAX_NOTES_CONTEXT,
  MAX_OUTCOME,
  MAX_PROMPT,
  TIME_PRESETS,
  aiNotesOf,
  aiSettingsOf,
  isAiApproach,
  minutesOf,
  tidyAiNotes,
  type AiApproach,
} from "@/app/lib/aiAssist";
import { repeatOf, repeatsOf } from "@/app/lib/repeats";
import { getTodayLocal } from "@/app/lib/today";
import { toast } from "@/app/store/toastStore";
import { describeDays } from "@/app/features/tasks/repeatLabels";
import { smallButtonClass } from "@/app/features/today-panel/panelStyles";
import { useAiStart, type AiStartTask } from "./aiStartStore";
import { copyText } from "./copyText";
import { SAVE_NOTES_ERROR, createNotesSaver, saveAiNotes, type SaveState } from "./saveNotes";
import { ASSISTANTS, assistantUrl, buildStartPrompt, type AssistantId, type StartPromptTask } from "./startPrompt";

const labelClass = "text-xs font-bold text-text-secondary";
const fieldClass = "pixel-input bg-black! px-3 py-2 text-sm";
/** One of several to choose from: the small button of the kit, lit when it is the one. */
const chipClass = (chosen: boolean) => `${smallButtonClass} ${chosen ? "pixel-btn-selected" : ""}`;

/** What the prompt says of a task: its track and what the track says of itself, its day,
 *  the tasks next to it, its files and, for one en bucle, its days. */
export function promptTaskOf({ track, item, dateKey, others }: AiStartTask, todayKey: string): StartPromptTask {
  const given = repeatOf(item.id);
  const rule = given ? repeatsOf(track).find((r) => r.id === given.ruleId) : undefined;
  const settings = aiSettingsOf(track);
  return {
    trackName: track.name,
    trackGoal: settings.goal,
    trackContext: settings.context,
    trackInstructions: settings.instructions,
    text: item.text,
    dateKey,
    todayKey,
    others: others.map(({ text, done }) => ({ text, done })),
    files: (item.files ?? []).map((file) => file.name),
    repeats: rule ? describeDays(rule.days) : undefined,
  };
}

/** What the window opens with: what the task keeps from the last time and, for what it
 *  doesn't, what its track says. */
export function windowStartOf(task: AiStartTask) {
  const kept = aiNotesOf(task.item);
  return {
    outcome: kept?.outcome ?? "",
    context: kept?.context ?? "",
    approach: isAiApproach(kept?.approach) ? kept.approach : aiSettingsOf(task.track).approach,
    minutes: kept?.minutes ?? null,
    manual: kept?.prompt ?? null,
  };
}

/** What the task is to keep of the window. The kind of help is kept only when it isn't the
 *  track's own, so a task nobody touched follows its track if that changes. */
export function notesToKeep(
  task: AiStartTask,
  now: { outcome: string; context: string; approach: AiApproach; minutes: number | null; manual: string | null }
): TaskAiNotes | null {
  return tidyAiNotes({
    outcome: now.outcome,
    context: now.context,
    approach: now.approach === aiSettingsOf(task.track).approach ? undefined : now.approach,
    minutes: now.minutes ?? undefined,
    prompt: now.manual ?? undefined,
  });
}

/** A change that would write the prompt again, waiting for a yes because the one on screen
 *  was edited by hand. Empty: only "Regenerar" was asked. */
interface Pending {
  approach?: AiApproach;
  time?: { minutes: number | null; custom: boolean };
}

/** For what appears because of a click somewhere else in the window: it is brought into
 *  view, whole, when it comes. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

const SAVED_WORDS: Record<SaveState, string> = {
  idle: "",
  saving: "Guardando…",
  saved: "Guardado en la tarea",
  error: "No se pudo guardar",
};

/** The prompt of a task: to choose how to be helped, read it, change it, copy it and take it
 *  to an assistant. Written here (startPrompt.ts): opening it asks no model for anything.
 *  What the user chooses and writes is kept in the task by itself. */
export function AiStartPanel({ task }: { task: AiStartTask }) {
  const id = useId();
  const [start] = useState(() => windowStartOf(task));
  const [outcome, setOutcome] = useState(start.outcome);
  const [context, setContext] = useState(start.context);
  const [approach, setApproach] = useState<AiApproach>(start.approach);
  const [minutes, setMinutes] = useState<number | null>(start.minutes);
  // "Personalizado": its field shows, with whatever is typed in it.
  const [custom, setCustom] = useState(
    () => start.minutes !== null && !(TIME_PRESETS as readonly number[]).includes(start.minutes)
  );
  const [customText, setCustomText] = useState(() => (custom && start.minutes !== null ? String(start.minutes) : ""));
  // The prompt as the user left it after typing in it; null while it is the one written here.
  const [manual, setManual] = useState<string | null>(start.manual);
  // Folded until asked for, unless something is written there.
  const [details, setDetails] = useState(() => start.outcome !== "" || start.context !== "");
  const [pending, setPending] = useState<Pending | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [copied, setCopied] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const generated = buildStartPrompt(
    promptTaskOf(task, getTodayLocal().dateKey),
    { outcome, context, minutes: minutes ?? undefined },
    approach
  );
  const prompt = manual ?? generated;
  const empty = prompt.trim() === "";
  const hint = AI_APPROACHES.find((one) => one.id === approach)?.hint;

  // ── Kept in the task ──
  const notes = JSON.stringify(notesToKeep(task, { outcome, context, approach, minutes, manual }));
  const [saver] = useState(() =>
    createNotesSaver(
      async (kept) => {
        try {
          const done = await saveAiNotes(task.cell, task.item.id, kept);
          if (done) task.onSaved?.(task.item.id, kept);
          return done;
        } catch (err) {
          toast.error(SAVE_NOTES_ERROR);
          throw err;
        }
      },
      notes,
      setSaveState
    )
  );
  useEffect(() => saver.schedule(notes), [saver, notes]);
  // Closing the window doesn't wait for the pause after the last change.
  useEffect(() => () => void saver.flush(), [saver]);

  // ── What writes the prompt again ──
  const apply = (change: Pending) => {
    if (change.approach) setApproach(change.approach);
    if (change.time) {
      setMinutes(change.time.minutes);
      setCustom(change.time.custom);
    }
  };
  /** A choice among the buttons. Over a prompt edited by hand, it asks first. */
  const choose = (change: Pending) => {
    if (manual !== null) setPending(change);
    else apply(change);
  };
  const replace = () => {
    if (pending) apply(pending);
    setManual(null);
    setPending(null);
  };
  const typedMinutes = minutesOf(Number(customText));
  const timeChosen = (value: number | "custom" | "none") =>
    value === "custom" ? custom : value === "none" ? !custom && minutes === null : !custom && minutes === value;

  const copy = async () => {
    if (await copyText(prompt.trim())) {
      // The button says so itself: a toast would cover it, and the two next to it, on a phone.
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      return;
    }
    // Left selected, to copy it by hand.
    promptRef.current?.select();
    toast.error("No se pudo copiar. El prompt quedó seleccionado: cópialo a mano.");
  };

  const openIn = (assistant: AssistantId) => {
    const text = prompt.trim();
    const { name } = ASSISTANTS[assistant];
    // Copied first, and the tab opened in the same click: after a wait the browser would block it.
    const copying = copyText(text);
    window.open(assistantUrl(assistant, text), "_blank", "noopener,noreferrer");
    void copying.then((done) => {
      if (done) toast.success(`Prompt copiado. Si ${name} no lo trae escrito, pégalo.`);
      else toast.error(`No se pudo copiar el prompt. Cópialo a mano antes de ir a ${name}.`);
    });
  };

  return (
    <div data-ai-panel className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <p className="flex min-w-0 items-start gap-2 text-sm leading-5 text-text-primary">
          <TrackIcon track={task.track} size={16} />
          <span className="min-w-0 break-words">
            «{task.item.text}» <span className="text-xs text-text-secondary">· {task.track.name}</span>
          </span>
        </p>
        <span
          role="status"
          data-ai-saved={saveState}
          className={`shrink-0 text-[11px] leading-5 ${saveState === "error" ? "text-danger" : "text-text-muted"}`}
        >
          {SAVED_WORDS[saveState]}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-3">
          {/* The kind of help: one click, and the prompt is another. */}
          <div className="flex flex-col gap-1.5">
            <p id={`${id}-approach`} className={labelClass}>
              Enfoque
            </p>
            <div role="group" aria-labelledby={`${id}-approach`} data-ai-approaches className="flex flex-wrap gap-1.5">
              {AI_APPROACHES.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  onClick={() => one.id !== approach && choose({ approach: one.id })}
                  aria-pressed={one.id === approach}
                  title={one.hint}
                  data-ai-approach={one.id}
                  className={chipClass(one.id === approach)}
                >
                  {one.name}
                </button>
              ))}
            </div>
            <p data-ai-hint className="text-[11px] leading-4 text-text-muted">
              {hint}
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <p id={`${id}-time`} className={labelClass}>
              Tiempo disponible
            </p>
            <div role="group" aria-labelledby={`${id}-time`} data-ai-times className="flex flex-wrap gap-1.5">
              {TIME_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => !timeChosen(preset) && choose({ time: { minutes: preset, custom: false } })}
                  aria-pressed={timeChosen(preset)}
                  aria-label={`${preset} minutos`}
                  data-ai-time={preset}
                  className={chipClass(timeChosen(preset))}
                >
                  {preset} min
                </button>
              ))}
              <button
                type="button"
                onClick={() => !custom && choose({ time: { minutes: typedMinutes ?? null, custom: true } })}
                aria-pressed={custom}
                data-ai-time="custom"
                className={chipClass(custom)}
              >
                Personalizado
              </button>
              <button
                type="button"
                onClick={() => !timeChosen("none") && choose({ time: { minutes: null, custom: false } })}
                aria-pressed={timeChosen("none")}
                data-ai-time="none"
                className={chipClass(timeChosen("none"))}
              >
                Sin límite
              </button>
            </div>
            {custom && (
              <label className="flex items-center gap-2 text-xs text-text-secondary">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_MINUTES}
                  step={1}
                  value={customText}
                  onChange={(e) => {
                    setCustomText(e.target.value);
                    setMinutes(minutesOf(Number(e.target.value)) ?? null);
                  }}
                  aria-label="Minutos disponibles"
                  data-ai-custom
                  placeholder="45"
                  className="pixel-input bg-black! h-9 w-20 px-2 text-sm pointer-coarse:h-10"
                />
                minutos
              </label>
            )}
          </div>

          {/* What only the user knows. Optional, and folded until wanted: the prompt is whole without it. */}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setDetails(!details)}
              aria-expanded={details}
              aria-controls={`${id}-details`}
              data-ai-details
              className="flex min-h-6 items-center gap-1 self-start py-0.5 text-left text-xs text-accent-soft hover:bg-dim hover:text-text-primary pointer-coarse:min-h-10"
            >
              <PixelIcon name={details ? "arrowDown" : "arrowRight"} />
              Resultado esperado y contexto
            </button>
            {details && (
              <div id={`${id}-details`} className="flex flex-col gap-2">
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${id}-outcome`} className={labelClass}>
                    Resultado esperado (opcional)
                  </label>
                  <input
                    id={`${id}-outcome`}
                    type="text"
                    value={outcome}
                    maxLength={MAX_OUTCOME}
                    onChange={(e) => setOutcome(e.target.value)}
                    placeholder="Ej.: un borrador"
                    className={fieldClass}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${id}-context`} className={labelClass}>
                    Contexto y recursos (opcional)
                  </label>
                  <textarea
                    id={`${id}-context`}
                    value={context}
                    maxLength={MAX_NOTES_CONTEXT}
                    onChange={(e) => setContext(e.target.value)}
                    rows={3}
                    placeholder="Lo que ya tienes, enlaces, límites…"
                    className={`${fieldClass} resize-none leading-5`}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Next to the choices, the prompt stays in sight while they scroll: what each one
            changes in it is seen at once. */}
        <div className="flex flex-col gap-1.5 sm:sticky sm:top-0 sm:self-start">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="flex items-center gap-2">
              <label htmlFor={`${id}-prompt`} className={labelClass}>
                Prompt
              </label>
              {/* Whose words they are: the app's, or the user's own. */}
              <span
                data-ai-origin={manual === null ? "generated" : "manual"}
                className={`px-1.5 text-[11px] leading-4 font-bold uppercase ${
                  manual === null ? "bg-dim text-text-secondary" : "bg-accent text-black"
                }`}
              >
                {manual === null ? "Generado" : "Editado a mano"}
              </span>
            </div>
            {manual !== null && !pending && (
              <button
                type="button"
                onClick={() => setPending({})}
                title="Volver al prompt generado con lo que elegiste"
                data-ai-regenerate
                className={smallButtonClass}
              >
                <PixelIcon name="repeat" />
                Regenerar
              </button>
            )}
          </div>
          {pending && (
            <div
              ref={intoView}
              role="group"
              aria-label="Reemplazar el prompt editado"
              data-ai-confirm
              className="pixel-box pixel-box-panel flex flex-col gap-2 p-2"
            >
              <p className="text-xs leading-4 text-text-primary">
                {pending.approach
                  ? `Cambiar a «${AI_APPROACHES.find((one) => one.id === pending.approach)?.name}» reemplaza el prompt que editaste a mano.`
                  : pending.time
                    ? "Cambiar el tiempo reemplaza el prompt que editaste a mano."
                    : "Regenerar reemplaza el prompt que editaste a mano."}{" "}
                Lo que escribiste en él se pierde.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={replace}
                  data-ai-replace
                  className={`${smallButtonClass} [--btn-frame:var(--danger)] [--btn-ink:var(--danger)]`}
                >
                  Reemplazar
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setPending(null)}
                  data-ai-keep
                  className={smallButtonClass}
                >
                  Conservar el mío
                </button>
              </div>
            </div>
          )}
          {manual !== null && !pending && (
            <p data-ai-edited className="text-[11px] leading-4 text-text-muted">
              Se guarda tal como lo dejaste. Lo que escribas en los campos no lo cambia.
            </p>
          )}
          <textarea
            id={`${id}-prompt`}
            ref={promptRef}
            data-ai-prompt
            value={prompt}
            maxLength={MAX_PROMPT}
            onChange={(e) => {
              setManual(e.target.value === generated ? null : e.target.value);
              setPending(null);
            }}
            spellCheck={false}
            // As tall as the window allows, and never taller than what shows of it: the
            // prompt scrolls inside its field, not with the window.
            className="pixel-input bg-black! h-56 resize-none px-3 py-2 text-[13px] leading-5 sm:h-[clamp(14rem,calc(90dvh-21rem),26rem)]"
          />
        </div>
      </div>

      {/* What leaves the app, and when: nothing by itself. "Abrir" takes the prompt in the
          address of the tab (startPrompt.ts), which that site and the browser's history get. */}
      <p data-ai-privacy className="text-[11px] leading-4 text-text-muted">
        GridMind no envía nada por su cuenta ni gasta tokens. Con «Copiar», el prompt se queda en tu portapapeles. Con
        «Abrir», además viaja en la dirección de la pestaña: llega a ese sitio al abrirla y queda en el historial del
        navegador.
      </p>

      {/* Under the content, not over it (ModalFooter). On a phone the two assistants share a row. */}
      <ModalFooter>
        <div data-ai-actions className="flex flex-wrap items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => void copy()}
            disabled={empty}
            data-ai-copy={copied ? "done" : ""}
            className="pixel-btn pixel-btn-primary pixel-brackets max-sm:w-full sm:min-w-40"
          >
            {copied && <PixelIcon name="check" />}
            {copied ? "Copiado" : "Copiar"}
          </button>
          <span role="status" data-ai-copied className="sr-only">
            {copied ? "Prompt copiado." : ""}
          </span>
          {(Object.keys(ASSISTANTS) as AssistantId[]).map((assistant) => (
            <button
              key={assistant}
              type="button"
              onClick={() => openIn(assistant)}
              disabled={empty}
              data-ai-open={assistant}
              title={`Copia el prompt y abre ${ASSISTANTS[assistant].name} en otra pestaña, con el prompt en su dirección`}
              className="pixel-btn pixel-btn-quiet sm:pixel-brackets max-sm:flex-1 max-sm:px-1 max-sm:font-sans max-sm:text-[11px] max-sm:font-bold"
            >
              Abrir {ASSISTANTS[assistant].name}
            </button>
          ))}
        </div>
      </ModalFooter>
    </div>
  );
}

/** The window of "Empezar con IA". Mounted once (ModalController); it opens over whatever
 *  is on screen, another window included, and gives it back as it was. */
export function AiStartModal() {
  const task = useAiStart((s) => s.task);
  const close = useAiStart((s) => s.close);

  return (
    <Modal open={task !== null} onClose={close} title="Empezar con IA" wide above>
      {task && <AiStartPanel key={`${task.track.id}/${task.item.id}/${task.dateKey}`} task={task} />}
    </Modal>
  );
}
