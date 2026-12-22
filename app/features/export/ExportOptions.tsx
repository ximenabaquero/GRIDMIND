"use client";
import { useId } from "react";
import { DownloadIcon } from "./DownloadIcon";
import type { ExportKind } from "./runExport";

const OPTIONS: { kind: ExportKind; title: string; description: string }[] = [
  {
    kind: "json",
    title: "Exportar JSON completo",
    description:
      "Copia de seguridad con tus tracks, cada día (tareas, sesiones, métricas y notas) y los resultados de los jefes.",
  },
  {
    kind: "csv",
    title: "Exportar CSV de actividad",
    description: "Una fila por cada día con actividad, lista para Excel u otra hoja de cálculo.",
  },
];

interface ExportOptionsProps {
  /** The export in flight, if any. */
  busy: ExportKind | null;
  onExport: (kind: ExportKind) => void;
}

/** The content of the «Exportar datos» modal: one button per file. */
export function ExportOptions({ busy, onExport }: ExportOptionsProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-secondary">Descarga una copia de tus datos en este dispositivo.</p>
      <div className="flex flex-col gap-2">
        {OPTIONS.map(({ kind, title, description }) => (
          <button
            key={kind}
            type="button"
            onClick={() => onExport(kind)}
            // Not `disabled` while exporting (the click is ignored): a disabled button loses
            // the focus, and with it the modal's focus trap.
            aria-disabled={busy !== null}
            aria-labelledby={`${id}-${kind}-title`}
            aria-describedby={`${id}-${kind}-description`}
            className={`flex w-full min-h-11 items-center gap-3 rounded-lg border border-border bg-bg-elevated px-3.5 py-3 text-left outline-none transition-colors hover:border-violet-500/40 hover:bg-violet-500/10 focus-visible:ring-2 focus-visible:ring-violet-400/60 aria-disabled:cursor-not-allowed aria-disabled:hover:border-border aria-disabled:hover:bg-bg-elevated ${
              busy !== null && busy !== kind ? "opacity-50" : ""
            }`}
          >
            <span className="flex w-5 h-5 shrink-0 items-center justify-center text-violet-300">
              {busy === kind ? (
                <span className="w-4 h-4 rounded-full border-2 border-white/25 border-t-white/80 animate-spin" />
              ) : (
                <DownloadIcon />
              )}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span id={`${id}-${kind}-title`} className="text-sm font-semibold text-text-primary">
                {busy === kind ? "Exportando…" : title}
              </span>
              <span id={`${id}-${kind}-description`} className="text-xs leading-snug text-text-secondary">
                {description}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
