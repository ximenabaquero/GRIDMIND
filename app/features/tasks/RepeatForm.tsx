"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { DAY_NAMES } from "@/app/features/calendar/dateLabels";
import type { RepeatDraft } from "./repeatActions";
import { DAY_LETTERS, EVERY_DAY, WEEKDAYS } from "./repeatLabels";

interface RepeatFormProps {
  /** What it is for, said above the fields: "Nueva tarea en bucle", "Repetir «…»". */
  title: string;
  initial: RepeatDraft;
  /** Resolves to whether it was saved: if not, the form stays with what was typed. */
  onSave: (draft: RepeatDraft) => Promise<boolean>;
  onCancel: () => void;
  /** Only for a rule that exists: the way out of the loop itself, which «Cancelar» is not
   *  (that one only closes the form). Whoever opened the form asks before stopping. */
  onStop?: () => void;
}

/** The text of a task "en bucle" and the days of the week it comes back on. */
export function RepeatForm({ title, initial, onSave, onCancel, onStop }: RepeatFormProps) {
  const [text, setText] = useState(initial.text);
  const [days, setDays] = useState<number[]>(initial.days);
  const [busy, setBusy] = useState(false);
  // Opened with its text already written: from a task, or to change a rule.
  const [written] = useState(initial.text !== "");
  const form = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const ready = text.trim() !== "" && days.length > 0 && !busy;

  useEffect(() => {
    // On a touch screen a focused field brings the keyboard up over the days, and with the
    // text already written the days are what is left to choose: there the form takes the
    // focus, not its field.
    const touch = written && window.matchMedia("(pointer: coarse)").matches;
    (touch ? form.current : field.current)?.focus({ preventScroll: true });
    // The whole of it: opened low in a short window, its buttons would be under the fold
    // or behind the fixed foot of the window.
    form.current?.scrollIntoView({ block: "nearest" });
  }, [written]);

  const toggleDay = (day: number) =>
    setDays((current) => (current.includes(day) ? current.filter((d) => d !== day) : [...current, day].sort((a, b) => a - b)));

  const save = async () => {
    if (!ready) return;
    setBusy(true);
    // Saved: whoever opened the form closes it, and this state goes with it.
    if (!(await onSave({ text: text.trim(), days }))) setBusy(false);
  };

  // Wherever the focus is in the form (the field, a day, a button), Escape leaves the form
  // only, not the whole window around it.
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCancel();
    }
    // Enter saves from the field, and from the form itself; on a button it presses the button.
    if (e.key === "Enter" && (e.target === field.current || e.target === form.current)) void save();
  };

  return (
    <div
      ref={form}
      role="group"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      data-repeat-form
      className="flex flex-col gap-2 border-2 border-border p-2"
    >
      <p className="break-words text-xs text-text-secondary">{title}</p>
      <input
        ref={field}
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Qué se repite…"
        aria-label="Tarea que se repite"
        className="pixel-input min-w-0 px-2 py-1.5 text-sm"
      />
      <div role="group" aria-label="Días en que se repite" className="grid grid-cols-7 gap-1.5 pr-1 pb-1">
        {DAY_LETTERS.map((letter, day) => (
          <button
            key={day}
            type="button"
            onClick={() => toggleDay(day)}
            aria-pressed={days.includes(day)}
            aria-label={DAY_NAMES[day]}
            className={`pixel-btn pixel-btn-sm px-0 ${days.includes(day) ? "pixel-btn-selected" : "pixel-btn-quiet"}`}
          >
            {letter}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 text-xs">
        {[
          { label: "Todos los días", value: EVERY_DAY },
          { label: "Lun a vie", value: WEEKDAYS },
        ].map(({ label, value }) => (
          <button
            key={label}
            type="button"
            onClick={() => setDays(value)}
            className="py-1 pointer-coarse:min-h-10 text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 pr-1 pb-1">
        <button type="button" onClick={save} disabled={!ready} className="pixel-btn pixel-btn-sm pixel-btn-primary pixel-brackets">
          Guardar
        </button>
        <button type="button" onClick={onCancel} className="pixel-btn pixel-btn-sm pixel-btn-quiet">
          Cancelar
        </button>
        {onStop && (
          // On the far side, away from the two answers of the form.
          <button
            type="button"
            onClick={onStop}
            data-repeat-stop
            className="ml-auto py-1 pointer-coarse:min-h-10 text-xs text-danger underline-offset-4 hover:underline"
          >
            Detener bucle
          </button>
        )}
      </div>
    </div>
  );
}
