"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { Cell, Track, TrackConfig } from "@/app/lib/types";
import {
  describeReflection,
  draftFromReflection,
  metricInReflection,
  reflectionLabel,
  type ReflectionDraft,
} from "./activityLogic";
import type { TaskDayActions } from "./taskDay";
import { useUnsavedStore } from "./unsavedStore";
import { ReflectForm } from "./ReflectForm";

interface TaskReflectionProps {
  track: Track;
  config: TrackConfig;
  /** The day as shown now. */
  cell: Cell;
  onSave: TaskDayActions["saveNote"];
}

/** The note, rating and metric of a task day: optional, folded until the user wants it, and
 *  independent of the tasks and of the day being done. The rating is stored when tapped;
 *  the fields, on leaving them or closing the modal. */
export function TaskReflection({ track, config, cell, onSave }: TaskReflectionProps) {
  const id = useId();
  // Kept when it couldn't be saved, also from the last time the modal was open.
  const unsaved = useUnsavedStore((s) => s.notes[cell.id]);
  const [open, setOpen] = useState(!!unsaved);
  const [typed, setTyped] = useState<ReflectionDraft | null>(null);
  const draft = typed ?? unsaved ?? draftFromReflection(cell.reflection);

  const summary = describeReflection(track, cell);
  const label = reflectionLabel(config);

  // Closing the modal from inside a field doesn't always leave it first.
  const saveTyped = useRef(() => {});
  useEffect(() => {
    saveTyped.current = () => {
      if (typed) void onSave(typed);
    };
  });
  useEffect(() => () => saveTyped.current(), []);

  return (
    <div className="flex flex-col gap-2 border-t border-white/10 pt-2">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={`${id}-form`}
        className="flex items-center gap-2 min-w-0 py-1.5 pointer-coarse:min-h-10 text-left text-xs font-medium text-text-muted hover:text-text-primary transition-colors"
      >
        <svg
          viewBox="0 0 10 10"
          fill="none"
          aria-hidden
          className={`shrink-0 w-2.5 h-2.5 transition-transform ${open ? "rotate-90" : ""}`}
        >
          <path d="M3.5 2l3 3-3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="shrink-0">
          {summary ? `${label[0].toUpperCase()}${label.slice(1)}` : `Añadir ${label}`}
        </span>
        {summary && !open && <span className="min-w-0 truncate font-normal text-text-secondary">{summary}</span>}
      </button>

      {open && (
        <div id={`${id}-form`} className="flex flex-col gap-2" onBlur={() => typed && void onSave(typed)}>
          <ReflectForm
            fields={config.reflectionFields}
            showMetric={metricInReflection(config)}
            draft={draft}
            onFeeling={(feeling) => {
              // A second tap takes the rating off.
              const next = { ...draft, feeling: draft.feeling === feeling ? null : feeling };
              setTyped(next);
              void onSave(next);
            }}
            onNotes={(notes) => setTyped({ ...draft, notes })}
            onMetric={(metric) => setTyped({ ...draft, metric })}
          />
          {unsaved ? (
            <p role="alert" className="flex items-center justify-between gap-2 text-xs text-red-400">
              No se guardó. Lo que escribiste sigue aquí.
              <button
                onClick={() => void onSave(draft)}
                className="shrink-0 px-2 py-1.5 pointer-coarse:min-h-10 rounded-md font-medium text-text-primary bg-white/5 hover:bg-white/10 transition-colors"
              >
                Reintentar
              </button>
            </p>
          ) : (
            <p className="text-[11px] text-text-muted">Se guarda sola y no marca el día como hecho.</p>
          )}
        </div>
      )}
    </div>
  );
}
