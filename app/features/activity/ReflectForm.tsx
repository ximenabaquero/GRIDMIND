"use client";
import { useId } from "react";
import type { ReflectionFields } from "@/app/lib/types";
import { FEELINGS, type Feeling, type ReflectionDraft } from "./activityLogic";
import { MetricField } from "./MetricField";

interface ReflectFormProps {
  fields: ReflectionFields;
  /** Task tracks take the metric here (session tracks, during the session). */
  showMetric: boolean;
  draft: ReflectionDraft;
  onFeeling: (feeling: Feeling) => void;
  onNotes: (notes: string) => void;
  onMetric: (metric: string) => void;
}

/** The optional reflection after an activity: how it felt, notes and (task
 *  tracks) the metric. Blank fields keep the previous values on save. */
export function ReflectForm({ fields, showMetric, draft, onFeeling, onNotes, onMetric }: ReflectFormProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      {fields.hasRating && (
        <div role="group" aria-labelledby={`${id}-feeling`} className="flex flex-col gap-2">
          <span id={`${id}-feeling`} className="text-xs font-medium text-text-muted">
            ¿Cómo te fue?
          </span>
          <div className="flex gap-2">
            {FEELINGS.map((f) => (
              <button
                key={f.key}
                onClick={() => onFeeling(f.key)}
                aria-pressed={draft.feeling === f.key}
                className={`flex-1 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                  draft.feeling === f.key
                    ? "bg-violet-500 text-white"
                    : "bg-white/5 text-text-muted hover:bg-white/10"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {showMetric && <MetricField label={fields.metricLabel} value={draft.metric} onChange={onMetric} />}

      {fields.hasNotes && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-notes`} className="text-xs font-medium text-text-muted">
            Notas (opcional)
          </label>
          <textarea
            id={`${id}-notes`}
            value={draft.notes}
            onChange={(e) => onNotes(e.target.value)}
            placeholder="¿Algo que quieras recordar?"
            className="bg-bg-elevated border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder-text-muted outline-none focus:border-violet-500 transition-colors resize-none h-20"
          />
        </div>
      )}
    </div>
  );
}
