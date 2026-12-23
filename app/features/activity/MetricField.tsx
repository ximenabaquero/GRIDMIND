"use client";
import { useId } from "react";

interface MetricFieldProps {
  /** The track's metric label (e.g. "BPM", "páginas"). */
  label?: string;
  value: string;
  onChange: (value: string) => void;
}

/** The number a track measures (BPM, pages, km…): typed during a session or
 *  with the reflection. Left blank, the previous value is kept on save. */
export function MetricField({ label, value, onChange }: MetricFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-xs font-bold text-text-secondary">
        {label || "Métrica"}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Escribe un valor"
        className="pixel-input px-3 py-2 text-sm"
      />
    </div>
  );
}
