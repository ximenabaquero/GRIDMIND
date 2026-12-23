"use client";
import { useId } from "react";
import type { Track } from "@/app/lib/types";
import { DOCUMENT_ACCEPT } from "./documentText";
import { MAX_ASSIGNEE_LENGTH, MAX_IMPORT_CHARS, cleanImportText } from "./importPayload";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { PixelLoader } from "@/app/components/pixel/PixelLoader";

export const TEXT_PICK_STATUS = "Sube la minuta de la reunión o pega sus notas.";
export const TEXT_READING_STATUS = "Extrayendo las tareas…";
export const TEXT_FILE_HINT = "Sube un .docx, .txt o .md de hasta 2 MB.";
export const TEXT_PLACEHOLDER = "…o pega aquí la minuta, el acta o la transcripción.";
export const TEXT_PRIVACY =
  "El texto, los nombres de tus tracks y el nombre que escribas se envían a Claude (Anthropic) para extraer las tareas. El archivo se lee en tu dispositivo y GridMind no guarda el texto. Podrás revisar todo antes de agregarlo.";
export const EXTRACT_BUTTON = "Extraer tareas";
export const AUTO_TRACK = "Automático";

const number = new Intl.NumberFormat("es-CO");

/** How long the text that would be sent is, and whether part of it would be left out. */
export function countImportText(text: string): { length: number; over: boolean } {
  const length = cleanImportText(text).length;
  return { length, over: length > MAX_IMPORT_CHARS };
}

interface TextSourceProps {
  tracks: Track[];
  text: string;
  /** The file the text came from, while it hasn't been edited away. */
  fileName: string | null;
  /** The file is being read. */
  readingFile: boolean;
  /** Why the picked file couldn't be read. */
  fileError: string | null;
  /** The track every task goes to, or null for «Automático». */
  trackId: string | null;
  assignee: string;
  /** The tasks are being extracted: the fields wait. */
  busy: boolean;
  onText: (text: string) => void;
  onFile: (file: File) => void;
  onTrack: (trackId: string | null) => void;
  onAssignee: (name: string) => void;
  onExtract: () => void;
  /** What goes right above the button: the error of the last try. */
  children?: React.ReactNode;
}

/** The «WORD / TEXTO» source of the scanner: a document or pasted notes, where
 *  the tasks go and whose to keep. It only shows and reports; the modal holds
 *  the state, so the text is still there after a review.
 *
 *  It is laid out by its own width (`@lg`: 512px), not the screen's. Wide, as in the
 *  modal on a computer, it takes two columns: the file and the two fields at the left, the
 *  text at the right, as tall as them, so the whole form fits a short window without
 *  scrolling. Narrow, as on a phone, it is one column in the order of the page. */
export function TextSource({
  tracks,
  text,
  fileName,
  readingFile,
  fileError,
  trackId,
  assignee,
  busy,
  onText,
  onFile,
  onTrack,
  onAssignee,
  onExtract,
  children,
}: TextSourceProps) {
  const countId = useId();
  const privacyId = useId();
  const { length, over } = countImportText(text);
  const empty = length === 0;

  return (
    <div className="@container flex flex-col gap-3">
      {/* In two columns the file's box and the text's own hint already say it: it is kept for
          screen readers only, and its line goes to the text. */}
      <p role="status" className="text-sm leading-snug text-text-secondary @lg:sr-only">
        {busy ? TEXT_READING_STATUS : TEXT_PICK_STATUS}
      </p>

      <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3 @lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-3 @lg:col-start-1 @lg:row-start-1">
        {/* A file dropped here is read like a picked one. */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file && !busy) onFile(file);
          }}
          className="flex items-center gap-3 border-2 border-dashed border-accent-strong bg-bg-elevated px-3 py-2.5"
        >
          {/* The column is too narrow for it next to the button. */}
          <span className="relative flex size-10 shrink-0 items-center justify-center text-text-muted @lg:hidden">
            {readingFile ? <PixelLoader /> : <PixelIcon name="page" scale={2} />}
          </span>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
            <p className="max-w-full text-xs leading-snug text-text-secondary [overflow-wrap:anywhere]">
              {readingFile ? "Leyendo el archivo…" : fileName ? `Archivo: ${fileName}` : TEXT_FILE_HINT}
            </p>
            <label className="pixel-btn pixel-btn-sm pixel-btn-quiet pixel-brackets relative mr-1 mb-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-white has-disabled:cursor-not-allowed has-disabled:opacity-40">
              {fileName ? "Cambiar archivo" : "Elegir archivo"}
              <input
                type="file"
                accept={DOCUMENT_ACCEPT}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  // So that choosing the same file again counts as a change.
                  e.target.value = "";
                  if (file) onFile(file);
                }}
              />
            </label>
          </div>
        </div>
        {fileError && (
          <p role="alert" className="text-xs text-danger">
            {fileError}
          </p>
        )}
        </div>

        {/* In two columns the text is as tall as the file and the fields together. */}
        <div className="flex min-w-0 flex-col gap-1 @lg:col-start-2 @lg:row-span-2 @lg:row-start-1">
          <textarea
            value={text}
            onChange={(e) => onText(e.target.value)}
            rows={6}
            aria-label="Texto de la reunión"
            aria-describedby={`${countId} ${privacyId}`}
            placeholder={TEXT_PLACEHOLDER}
            className="pixel-input max-h-56 min-h-28 w-full resize-y px-2.5 py-1.5 text-sm leading-snug @lg:max-h-none @lg:flex-1 @lg:resize-none"
          />
          <p id={countId} className={`text-xs ${over ? "text-danger" : "text-text-muted"}`}>
            {number.format(length)} / {number.format(MAX_IMPORT_CHARS)} caracteres
            {over && `. Solo se analizarán los primeros ${number.format(MAX_IMPORT_CHARS)}.`}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-2 @lg:col-start-1 @lg:row-start-2 @lg:flex-col @lg:flex-nowrap">
          <label className="flex min-w-0 flex-1 basis-36 flex-col gap-1 text-xs text-text-secondary @lg:flex-none @lg:basis-auto">
            Track destino
            <select
              value={trackId ?? ""}
              onChange={(e) => onTrack(e.target.value || null)}
              className="pixel-input pixel-select min-h-10 w-full min-w-0 pl-1.5 text-sm"
            >
              <option value="">{AUTO_TRACK}</option>
              {tracks.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-[1.4] basis-52 flex-col gap-1 text-xs text-text-secondary @lg:flex-none @lg:basis-auto">
            Solo tareas de:
            <input
              type="text"
              value={assignee}
              maxLength={MAX_ASSIGNEE_LENGTH}
              onChange={(e) => onAssignee(e.target.value)}
              placeholder="Tu nombre, opcional"
              autoComplete="off"
              className="pixel-input min-h-10 w-full min-w-0 px-2.5 text-sm"
            />
          </label>
        </div>
      </fieldset>

      <p id={privacyId} className="text-xs text-text-muted">
        {TEXT_PRIVACY}
      </p>

      {/* Stays at the bottom of the modal, which scrolls: on a phone, and in a very short
          window, the form is taller than the screen.
          The negative offsets cover the padding of the modal's scroll area, as in the review. */}
      <div className="sticky -bottom-3 -mx-3 -mb-3 flex flex-col gap-2.5 border-t-2 border-border bg-black px-3 pt-3 pb-4">
        {children}
        <button
          type="button"
          onClick={onExtract}
          disabled={empty || readingFile}
          // Not disabled while it works (the modal ignores the click): it would lose the focus.
          aria-disabled={busy}
          className="pixel-btn pixel-btn-primary pixel-brackets w-full min-h-11"
        >
          {busy ? "Extrayendo…" : EXTRACT_BUTTON}
        </button>
      </div>
    </div>
  );
}
