"use client";
import { useId } from "react";
import type { Track } from "@/app/lib/types";
import { MAX_TASK_TEXT_LENGTH, cleanTaskText } from "./scannedTasks";
import { isDateKey } from "./scanPayload";
import type { ScanRow } from "./scanRows";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";

interface ScanTaskRowProps {
  row: ScanRow;
  /** Position in the list, from 1: tells the fields of one task from another's. */
  number: number;
  tracks: Track[];
  /** Its track already has, on that day, a task that reads the same (isRepeated). */
  repeated: boolean;
  onChange: (changes: Partial<Omit<ScanRow, "id">>) => void;
}

// A field that isn't valid turns rose by its aria-invalid (see pixel-input).
const fieldClass = "pixel-input min-h-10 min-w-0";

/** One detected task, editable before it is saved. */
export function ScanTaskRow({ row, number, tracks, repeated, onChange }: ScanTaskRowProps) {
  const repeatedId = useId();
  const textValid = !row.include || cleanTaskText(row.text) !== "";
  const dateValid = !row.include || isDateKey(row.date);
  const name = cleanTaskText(row.text) || `tarea ${number}`;
  // The fields of a task left out fade, not the whole row: the note under them says why
  // it starts left out, and has to stay readable.
  const fade = `transition-opacity ${row.include ? "" : "opacity-50"}`;

  return (
    <li aria-label={`Tarea ${number}`} className="flex flex-col gap-1.5 py-2.5">
      <div className={`flex items-start gap-1 ${fade}`}>
        <label className="flex w-10 h-10 -ml-2.5 shrink-0 items-center justify-center cursor-pointer">
          <input
            type="checkbox"
            checked={row.include}
            onChange={(e) => onChange({ include: e.target.checked })}
            aria-label={`Incluir: ${name}`}
            aria-describedby={repeated ? repeatedId : undefined}
            className="pixel-checkbox"
          />
        </label>
        {/* A textarea that grows with its text: in an <input> a long task is cut, and
            this is where the user checks how it was read. It stays a single line of text. */}
        <textarea
          rows={1}
          value={row.text}
          maxLength={MAX_TASK_TEXT_LENGTH}
          onChange={(e) => onChange({ text: e.target.value.replace(/\n/g, " ") })}
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
          aria-label={`Texto de la tarea ${number}`}
          aria-invalid={!textValid}
          placeholder="Escribe la tarea…"
          className={`${fieldClass} field-sizing-content flex-1 max-h-56 resize-none px-2.5 py-1.5 leading-snug ${
            row.done ? "line-through decoration-2 text-text-secondary" : ""
          }`}
        />
        <button
          type="button"
          onClick={() => onChange({ done: !row.done })}
          aria-label={row.done ? `Desmarcar: ${name}` : `Marcar como hecha: ${name}`}
          title={row.done ? "Ya hecha" : "Pendiente"}
          className="flex w-10 h-10 -mr-2 shrink-0 items-center justify-center hover:bg-dim"
        >
          {/* A stone like the grid's: filled with its check when done, an empty socket when not. */}
          <span
            className={`flex size-6 items-center justify-center ${
              row.done ? "pixel-gem-done" : "pixel-gem-empty text-border"
            }`}
          >
            {!row.done && <PixelIcon name="check" />}
          </span>
        </button>
      </div>

      {/* On a narrow phone the track takes its own line: next to the date, the monospace name is cut. */}
      <div className={`flex flex-wrap gap-2 ${fade}`}>
        <select
          value={row.trackId}
          onChange={(e) => onChange({ trackId: e.target.value })}
          aria-label={`Track de la tarea ${number}`}
          className={`${fieldClass} pixel-select min-w-0 flex-1 pl-1.5 max-[419px]:basis-full`}
        >
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.icon} {t.name}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={row.date}
          onChange={(e) => onChange({ date: e.target.value })}
          aria-label={`Fecha de la tarea ${number}`}
          aria-invalid={!dateValid}
          className={`${fieldClass} w-36 shrink-0 px-1.5 max-[419px]:w-full`}
        />
      </div>

      {repeated && (
        <p
          id={repeatedId}
          className="self-start whitespace-nowrap bg-dim px-2 py-0.5 text-[11px] font-bold text-text-secondary"
        >
          Ya existe ese día
        </p>
      )}
    </li>
  );
}
