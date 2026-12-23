"use client";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { FILE_ACCEPT, MAX_FILES_PER_TASK, filesOf, sizeWords } from "@/app/lib/taskFiles";
import type { Cell, Item, TaskFile } from "@/app/lib/types";
import { attachFile, openFile, removeFile } from "./fileActions";
import { NO_UPLOADS, uploadKey, useUploads } from "./uploads";

/** What the clip of a task says to a screen reader. */
export function filesLabel(text: string, count: number): string {
  if (count === 0) return `Adjuntar archivos a «${text}»`;
  return `${count} ${count === 1 ? "archivo" : "archivos"} de «${text}»`;
}

interface FilesButtonProps {
  item: Item;
  open: boolean;
  onToggle: () => void;
  /** The size of the button: each list of tasks has its own. */
  className: string;
}

/** The clip of a task: it opens and closes its files, and is lit when it has any. */
export function FilesButton({ item, open, onToggle, className }: FilesButtonProps) {
  const count = filesOf(item).length;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={filesLabel(item.text, count)}
      title={count === 0 ? "Adjuntar archivos" : `${count} ${count === 1 ? "archivo" : "archivos"}`}
      data-files-toggle={count}
      // Lit, it also has a frame: the two colours alone are hard to tell apart.
      className={`${className} hover:bg-dim ${
        count > 0 ? "text-accent shadow-[inset_0_0_0_2px_var(--accent)]" : "text-text-muted hover:text-text-primary"
      }`}
    >
      <PixelIcon name="clip" />
    </button>
  );
}

const smallButton = "pixel-btn pixel-btn-quiet min-h-7 shrink-0 px-2 font-sans text-[11px] leading-3 font-bold [--btn-shadow:transparent] pointer-coarse:h-10";

interface TaskFilesProps {
  /** The day of the task, as last seen. */
  cell: Cell;
  item: Item;
}

/** The files of a task: attach one, open it, take it out. The files are in the S3 bucket
 *  (app/api/task-files); the task only keeps their names and where they are. */
export function TaskFiles({ cell, item }: TaskFilesProps) {
  const files = filesOf(item);
  // The files on their way up. Not kept here: this box may close and open again meanwhile.
  const uploading = useUploads((state) => state.names[uploadKey(cell.id, item.id)]) ?? NO_UPLOADS;
  // Opened low in a short window, the box would be under the fold or a window's fixed foot.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
  // The file being opened or deleted, and the one whose deletion is being asked about.
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    // Emptied, so that picking the same file again is a change too.
    e.target.value = "";
    if (!picked || uploading.length > 0) return;
    await attachFile(cell, item, picked);
  };

  const run = async (file: TaskFile, action: () => Promise<boolean>) => {
    if (busy !== null) return;
    setBusy(file.id);
    await action();
    setBusy(null);
    setAsking(null);
  };

  return (
    <div
      ref={box}
      role="group"
      aria-label={`Archivos de «${item.text}»`}
      data-task-files
      className="flex flex-col gap-1.5 border-2 border-border p-2"
    >
      <p className="break-words text-xs leading-4 text-text-secondary">Archivos de «{item.text}»</p>

      {files.length > 0 && (
        <ul className="flex flex-col gap-1">
          {files.map((file) =>
            asking === file.id ? (
              <li key={file.id} data-task-file={file.id} className="flex flex-wrap items-center gap-1.5">
                <span className="min-w-0 flex-1 basis-32 break-words text-xs leading-4 text-text-primary">
                  ¿Borrar «{file.name}» para siempre?
                </span>
                <button
                  type="button"
                  onClick={() => void run(file, () => removeFile(cell, item, file))}
                  disabled={busy !== null}
                  aria-label={busy === file.id ? `Borrando «${file.name}»…` : `Sí, borrar «${file.name}»`}
                  className={`${smallButton} text-danger`}
                >
                  {busy === file.id ? "Borrando…" : "Sí, borrar"}
                </button>
                <button
                  type="button"
                  onClick={() => setAsking(null)}
                  disabled={busy !== null}
                  aria-label={`No borrar «${file.name}»`}
                  className={smallButton}
                >
                  No
                </button>
              </li>
            ) : (
              <li key={file.id} data-task-file={file.id} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void run(file, () => openFile(file))}
                  disabled={busy !== null}
                  aria-label={`Abrir «${file.name}»`}
                  title={file.name}
                  className="min-w-0 flex-1 truncate py-0.5 text-left text-sm leading-5 text-accent-soft underline underline-offset-4 hover:text-text-primary pointer-coarse:min-h-10"
                >
                  {file.name}
                </button>
                <span className="shrink-0 text-[11px] leading-4 text-text-muted">{sizeWords(file.size)}</span>
                <button
                  type="button"
                  onClick={() => setAsking(file.id)}
                  disabled={busy !== null}
                  aria-label={`Quitar «${file.name}»`}
                  title="Quitar"
                  className="flex size-7 shrink-0 items-center justify-center text-text-muted hover:bg-dim hover:text-danger pointer-coarse:size-10"
                >
                  <PixelIcon name="trash" />
                </button>
              </li>
            )
          )}
        </ul>
      )}

      {/* Always there, so a screen reader says it when the text arrives. */}
      <p role="status" className={uploading.length > 0 ? "break-words text-xs leading-4 text-text-secondary" : "sr-only"}>
        {uploading.map((name) => `Subiendo «${name}»…`).join(" ")}
      </p>
      {uploading.length > 0 ? null : files.length >= MAX_FILES_PER_TASK ? (
        <p className="text-xs leading-4 text-text-secondary">Esta tarea ya tiene sus {MAX_FILES_PER_TASK} archivos.</p>
      ) : (
        <label className="relative flex h-8 w-fit cursor-pointer items-center gap-1.5 px-2 text-xs leading-4 text-text-secondary hover:bg-dim hover:text-text-primary has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white pointer-coarse:h-10">
          <PixelIcon name="clip" />
          Adjuntar archivo
          <input
            type="file"
            accept={FILE_ACCEPT}
            onChange={(e) => void pick(e)}
            aria-label={`Adjuntar un archivo a «${item.text}»`}
            className="sr-only"
          />
        </label>
      )}

      <p className="text-[11px] leading-4 text-text-muted">
        PDF, imágenes, Word, Excel, PowerPoint, texto o ZIP. Hasta 15 MB cada uno.
      </p>
    </div>
  );
}
