"use client";
import type { Track } from "@/app/lib/types";
import { MAX_TASK_TEXT_LENGTH, cleanTaskText } from "./scannedTasks";
import { isDateKey } from "./scanPayload";
import type { ScanRow } from "./scanRows";

interface ScanTaskRowProps {
  row: ScanRow;
  /** Position in the list, from 1: tells the fields of one task from another's. */
  number: number;
  tracks: Track[];
  onChange: (changes: Partial<Omit<ScanRow, "id">>) => void;
}

const fieldClass =
  "min-h-10 min-w-0 bg-bg-elevated border rounded-md text-text-primary outline-none focus:border-white/20 transition-colors";
const borderClass = (valid: boolean) => (valid ? "border-border" : "border-red-500/50");

/** One detected task, editable before it is saved. */
export function ScanTaskRow({ row, number, tracks, onChange }: ScanTaskRowProps) {
  const textValid = !row.include || cleanTaskText(row.text) !== "";
  const dateValid = !row.include || isDateKey(row.date);
  const name = cleanTaskText(row.text) || `tarea ${number}`;

  return (
    <li
      aria-label={`Tarea ${number}`}
      className={`flex flex-col gap-1.5 py-2.5 transition-opacity ${row.include ? "" : "opacity-50"}`}
    >
      <div className="flex items-start gap-1">
        <label className="flex w-10 h-10 -ml-2.5 shrink-0 items-center justify-center cursor-pointer">
          <input
            type="checkbox"
            checked={row.include}
            onChange={(e) => onChange({ include: e.target.checked })}
            aria-label={`Incluir: ${name}`}
            className="w-5 h-5 accent-violet-500"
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
          className={`${fieldClass} ${borderClass(textValid)} field-sizing-content flex-1 max-h-56 resize-none px-2.5 py-2 leading-snug placeholder:text-text-muted ${
            row.done ? "line-through text-text-secondary" : ""
          }`}
        />
        <button
          type="button"
          onClick={() => onChange({ done: !row.done })}
          aria-label={row.done ? `Desmarcar: ${name}` : `Marcar como hecha: ${name}`}
          title={row.done ? "Ya hecha" : "Pendiente"}
          className="flex w-10 h-10 -mr-2 shrink-0 items-center justify-center rounded-md hover:bg-white/5 transition-colors"
        >
          <span
            className={`flex w-6 h-6 items-center justify-center rounded-full border transition-colors ${
              row.done ? "bg-emerald-500/20 border-emerald-500/60 text-emerald-400" : "border-white/20 text-white/25"
            }`}
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" aria-hidden="true">
              <path d="M4 8.5l2.5 2.5L12 5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
      </div>

      <div className="flex gap-1.5">
        <select
          value={row.trackId}
          onChange={(e) => onChange({ trackId: e.target.value })}
          aria-label={`Track de la tarea ${number}`}
          className={`${fieldClass} border-border flex-1 px-1`}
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
          className={`${fieldClass} ${borderClass(dateValid)} w-34 shrink-0 px-2`}
        />
      </div>
    </li>
  );
}
