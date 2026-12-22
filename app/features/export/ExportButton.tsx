"use client";
import { useRef, useState } from "react";
import { Modal } from "@/app/components/Modal";
import { NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import { toast } from "@/app/store/toastStore";
import { DownloadIcon } from "./DownloadIcon";
import { ExportOptions } from "./ExportOptions";
import { runExport } from "./runExport";
import type { ExportKind } from "./runExport";

const EXPORT_ERROR = "No se pudieron exportar tus datos. Revisa tu conexión e inténtalo de nuevo.";

/** The header's «Exportar datos» button together with its modal. The modal's state lives
 *  here, not in uiStore: nothing else opens it, and it is the only modal of the feature. */
export function ExportButton() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportKind | null>(null);
  // Mirrors of `busy` and `open` for the export in flight, which outlives the render (and
  // maybe the modal) that started it.
  const busyRef = useRef(false);
  const openRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const show = () => {
    openRef.current = true;
    setOpen(true);
  };

  const close = () => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    // Back to where the user was: without this the focus is left on nothing.
    buttonRef.current?.focus();
  };

  const startExport = async (kind: ExportKind) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    try {
      const fileName = await runExport(kind);
      toast.success(`Exportación lista: ${fileName}`);
      close();
    } catch (err) {
      // Nothing was downloaded: the file is only built once every read has succeeded.
      console.error("[ExportButton] Failed to export:", err);
      toast.error(err instanceof Error && err.message === NO_SESSION_ERROR ? NO_SESSION_ERROR : EXPORT_ERROR);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={show}
        aria-label="Exportar datos"
        title="Exportar datos"
        aria-haspopup="dialog"
        className="flex items-center justify-center w-10 h-10 shrink-0 rounded-lg text-text-muted hover:text-violet-300 border border-border hover:border-violet-500/40 hover:bg-violet-500/10 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60"
      >
        <DownloadIcon />
      </button>
      <Modal open={open} onClose={close} title="Exportar datos">
        <ExportOptions busy={busy} onExport={(kind) => void startExport(kind)} />
      </Modal>
    </>
  );
}
