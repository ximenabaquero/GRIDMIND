"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useTrackStore } from "@/app/store/trackStore";
import { useUIStore } from "@/app/store/uiStore";
import { toast } from "@/app/store/toastStore";
import { compressImage } from "./compressImage";
import type { CompressedImage } from "./compressImage";
import type { StoredTasks } from "./duplicates";
import { requestScan } from "./requestScan";
import { saveScannedTasks } from "./saveScannedTasks";
import { ScanError } from "./scanError";
import { toScanTracks } from "./scanPayload";
import { MAX_TASKS } from "./scannedTasks";
import { isRepeated, isRowComplete, toScanRows } from "./scanRows";
import type { ScanRow } from "./scanRows";
import {
  addedTasksMessage,
  foundTasksMessage,
  nothingNewMessage,
  partialSaveMessage,
  reopenedCellsMessage,
} from "./scanMessages";
import { ScanTaskRow } from "./ScanTaskRow";
import { readStoredTasks } from "./storedCells";

type Phase = "pick" | "reading" | "error" | "review";

const READ_ERROR = "No se pudo leer la nota. Inténtalo de nuevo.";
const REPEATED_UNKNOWN = "No se pudo comprobar si alguna ya existe: revisa que no se repitan.";
const STORED_READ_ERROR =
  "No se guardó nada: no se pudieron consultar las tareas que ya tienes en esos días. Revisa tu conexión e inténtalo de nuevo.";
const SAVE_ERROR = "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.";

function ErrorNotice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-2.5 text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2.5"
    >
      {children}
    </div>
  );
}

/** Reads the tasks in a photo and adds the ones the user approves to their days.
 *  Nothing is stored until then. */
export function ScanTasksModal() {
  const tracks = useTrackStore((s) => s.tracks);
  const tracksLoading = useTrackStore((s) => s.status === "idle" || s.status === "loading");
  const closeModal = useUIStore((s) => s.closeModal);
  const setCloseLocked = useUIStore((s) => s.setCloseLocked);

  const [phase, setPhase] = useState<Phase>("pick");
  const [image, setImage] = useState<CompressedImage | null>(null);
  const [rows, setRows] = useState<ScanRow[]>([]);
  // How many the photo had: `rows` gets shorter when only some could be saved.
  const [found, setFound] = useState(0);
  // How many of those their day already had: they started left out.
  const [foundRepeated, setFoundRepeated] = useState(0);
  // What the days of the photo had when it was read, to tell the repeated tasks.
  // Null: it couldn't be read, and the review goes on without that check.
  const [stored, setStored] = useState<StoredTasks | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Guards against a second save while one is in flight (double tap).
  const savingRef = useRef(false);
  // Cells reopened by the saves so far: a retry adds to the ones before it.
  const reopenedRef = useRef(0);
  // The reading in flight: another photo, or closing the modal, cancels it.
  const readingRef = useRef<AbortController | null>(null);
  useEffect(() => () => readingRef.current?.abort(), []);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const read = async (source: File | CompressedImage) => {
    readingRef.current?.abort();
    const reading = new AbortController();
    readingRef.current = reading;
    setPhase("reading");
    setError(null);
    setRows([]);
    if (source instanceof File) setImage(null);
    try {
      const picture = source instanceof File ? await compressImage(source) : source;
      if (reading.signal.aborted) return;
      setImage(picture);
      const tasks = await requestScan(picture, toScanTracks(tracks), reading.signal);
      if (reading.signal.aborted) return;
      // Never rejects: what was detected is shown even if this can't be read.
      const storedTasks = await readStoredTasks(tasks);
      if (reading.signal.aborted) return;
      const scanned = toScanRows(tasks, storedTasks);
      setStored(storedTasks);
      setRows(scanned);
      setFound(tasks.length);
      setFoundRepeated(scanned.filter((row) => !row.include).length);
      setPhase("review");
    } catch (err) {
      if (reading.signal.aborted) return;
      // Technical details are already in the console; ScanError messages are for the user.
      if (!(err instanceof ScanError)) console.error("[ScanTasksModal] Failed to read the photo:", err);
      setError(err instanceof ScanError ? err.message : READ_ERROR);
      setPhase("error");
    }
  };

  const updateRow = (id: string, changes: Partial<Omit<ScanRow, "id">>) =>
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...changes } : row)));

  const included = rows.filter((row) => row.include);
  const incomplete = included.some((row) => !isRowComplete(row));
  // By what each row says now: changing its text, track or day changes the answer.
  const repeatedIds = new Set(rows.filter((row) => isRepeated(row, stored)).map((row) => row.id));
  const nothingNew = included.length === 0 && repeatedIds.size === rows.length;

  const save = async () => {
    if (savingRef.current || included.length === 0 || incomplete) return;
    savingRef.current = true;
    setSaving(true);
    // Closing halfway would leave the user without knowing what was stored.
    setCloseLocked(true);
    setError(null);
    try {
      const { savedIds, reopenedCells } = await saveScannedTasks(included);
      reopenedRef.current += reopenedCells;
      if (savedIds.size === included.length) {
        toast.success(
          [addedTasksMessage(savedIds.size), reopenedCellsMessage(reopenedRef.current)].filter(Boolean).join(". "),
          reopenedRef.current > 0 ? { duration: 8000 } : undefined
        );
        closeModal();
        return;
      }
      // Only what failed stays, so trying again can't add the rest twice.
      setRows((prev) => prev.filter((row) => !savedIds.has(row.id)));
      setError(savedIds.size === 0 ? SAVE_ERROR : partialSaveMessage(savedIds.size, included.length - savedIds.size));
    } catch (err) {
      console.error("[ScanTasksModal] Failed to read the stored tasks:", err);
      setError(STORED_READ_ERROR);
    } finally {
      savingRef.current = false;
      setSaving(false);
      setCloseLocked(false);
    }
  };

  if (tracks.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        {tracksLoading ? "Cargando tus tracks…" : "Primero agrega un track: ahí se guardarán las tareas de tu foto."}
      </p>
    );
  }

  const status = {
    pick: "Toma una foto de tu cuaderno o elige un pantallazo.",
    reading: "Leyendo tu nota…",
    error: "",
    review: foundTasksMessage(found, foundRepeated),
  }[phase];

  return (
    <div className="flex flex-col gap-3">
      {/* The photo and its button keep their place in every phase, so the focus isn't lost. */}
      <div className="flex items-center gap-3">
        <div className="relative flex w-20 h-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-bg-elevated text-text-muted">
          {image ? (
            <Image src={image.dataUrl} alt="Foto elegida" fill unoptimized className="object-cover" />
          ) : (
            <svg viewBox="0 0 16 16" fill="none" className="w-7 h-7" aria-hidden="true">
              <path
                d="M4 1.8h5.5L13 5.3v8.2a.7.7 0 0 1-.7.7H4a.7.7 0 0 1-.7-.7v-11a.7.7 0 0 1 .7-.7ZM5.5 7.5h5M5.5 10h5M5.5 5h2"
                stroke="currentColor"
                strokeWidth="1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
          {phase === "reading" && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/50">
              <span className="w-6 h-6 rounded-full border-2 border-white/25 border-t-white/80 animate-spin" />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <p role="status" className="text-sm leading-snug text-text-secondary empty:hidden">
            {status}
          </p>
          <label
            className={`relative inline-flex min-h-10 cursor-pointer items-center rounded-md border px-3 text-sm font-medium transition-colors has-focus-visible:ring-2 has-focus-visible:ring-violet-400/60 has-disabled:cursor-not-allowed has-disabled:opacity-40 ${
              phase === "pick"
                ? "bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 border-violet-500/30"
                : "bg-white/5 hover:bg-white/10 text-text-secondary border-white/10"
            }`}
          >
            {phase === "pick" ? "Elegir foto" : "Elegir otra foto"}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              disabled={saving}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                // So that choosing the same file again counts as a change.
                e.target.value = "";
                if (file) void read(file);
              }}
            />
          </label>
        </div>
      </div>

      {phase === "pick" && (
        <p className="text-xs text-text-muted">
          La foto y los nombres de tus tracks se envían a Claude (Anthropic) para leerla; GridMind no guarda la foto. Podrás
          revisar todo antes de agregarlo.
        </p>
      )}

      {phase === "error" && (
        <ErrorNotice>
          <p>{error}</p>
          {/* Without an image the file itself was the problem: the same one would fail again. */}
          {image && (
            <button
              type="button"
              onClick={() => {
                // This button goes away: without the focus in the modal, Tab would reach the page behind it.
                fileInputRef.current?.focus();
                void read(image);
              }}
              className="min-h-10 self-start px-4 rounded-md bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 border border-violet-500/30 font-medium transition-colors"
            >
              Reintentar
            </button>
          )}
        </ErrorNotice>
      )}

      {phase === "review" && rows.length > 0 && (
        <>
          <p className="text-xs text-text-muted">
            Corrige lo que haga falta y desmarca las que no quieras. El ✓ de la derecha indica que ya está hecha.
            {found === MAX_TASKS && ` Se muestran las primeras ${MAX_TASKS}.`}
          </p>
          {stored === null && <p className="text-xs text-amber-400">{REPEATED_UNKNOWN}</p>}
          <fieldset disabled={saving} aria-label="Tareas detectadas" className="min-w-0">
            {/* The scroll margin keeps the focused field above the save button, which covers the end of the list. */}
            <ul
              className={`flex flex-col divide-y divide-border border-t border-border ${
                error ? "**:scroll-mb-56" : "**:scroll-mb-28"
              }`}
            >
              {rows.map((row, i) => (
                <ScanTaskRow
                  key={row.id}
                  row={row}
                  number={i + 1}
                  tracks={tracks}
                  repeated={repeatedIds.has(row.id)}
                  onChange={(changes) => updateRow(row.id, changes)}
                />
              ))}
            </ul>
          </fieldset>

          {/* Stays at the bottom of the modal, which scrolls, however long the list is.
              The negative offsets cover the padding of the modal's scroll area. */}
          <div className="sticky -bottom-5 -mx-5 -mb-5 flex flex-col gap-2.5 px-5 pt-3 pb-5 bg-bg-surface border-t border-border">
            {incomplete && (
              <p className="text-xs text-amber-400">Hay tareas incluidas sin texto o sin una fecha válida.</p>
            )}
            {nothingNew && <p className="text-xs text-text-secondary">{nothingNewMessage(rows.length)}</p>}
            {error && (
              <ErrorNotice>
                <p>{error}</p>
              </ErrorNotice>
            )}
            <button
              type="button"
              onClick={() => void save()}
              disabled={included.length === 0 || incomplete}
              // Not disabled while saving (save() ignores the click): it would lose the focus.
              aria-disabled={saving}
              className="w-full min-h-11 px-4 rounded-md font-medium text-sm bg-violet-500 text-white hover:bg-violet-600 transition-colors disabled:opacity-40 disabled:hover:bg-violet-500 aria-disabled:opacity-40 aria-disabled:hover:bg-violet-500"
            >
              {saving ? "Guardando…" : `Agregar tareas (${included.length})`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
