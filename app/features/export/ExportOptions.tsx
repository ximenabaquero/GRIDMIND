"use client";
import { useId } from "react";
import { PixelLoader } from "@/app/components/pixel/PixelLoader";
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
            // A menu option: violet frame, lit while the pointer is over it.
            className={`pixel-box pixel-box-violet flex w-full min-h-11 cursor-pointer items-center gap-3 px-3 py-3 text-left hover:[--box-fill:var(--accent-shadow)] hover:[--box-frame:var(--accent)] aria-disabled:cursor-not-allowed aria-disabled:hover:[--box-fill:#000000] aria-disabled:hover:[--box-frame:var(--accent-strong)] ${
              busy !== null && busy !== kind ? "opacity-50" : ""
            }`}
          >
            <span className="flex w-7 shrink-0 items-center justify-center text-accent">
              {busy === kind ? <PixelLoader /> : <DownloadIcon />}
            </span>
            <span className="flex min-w-0 flex-col gap-1">
              <span id={`${id}-${kind}-title`} className="font-pixel text-base leading-5 text-text-primary break-words">
                {busy === kind ? "Exportando…" : title}
              </span>
              <span id={`${id}-${kind}-description`} className="text-xs leading-4 text-text-secondary">
                {description}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
