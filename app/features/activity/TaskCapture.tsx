"use client";
import { useRef, useState } from "react";
import type { Item } from "@/app/lib/types";
import type { TaskDayActions } from "./taskDay";
import type { UnsavedTask } from "./unsavedStore";

interface TaskCaptureProps {
  items: Item[];
  /** The track's color, for checked items. */
  color: string;
  /** Tasks that couldn't be saved. The first one goes back to the field, once it is free. */
  unsaved: readonly UnsavedTask[];
  /** The user has that one again (typing over it, or adding it). */
  onTakeUnsaved: (id: string) => void;
  actions: Pick<TaskDayActions, "addTask" | "toggleTask" | "renameTask" | "removeTask">;
}

const inputClass =
  "min-w-0 flex-1 bg-bg-elevated border border-border rounded-md text-sm text-text-primary placeholder-text-muted outline-none focus:border-violet-500 transition-colors";
/** The buttons of each task: a comfortable size to tap on touch screens. */
const iconButtonClass =
  "shrink-0 w-7 h-7 pointer-coarse:w-10 pointer-coarse:h-10 flex items-center justify-center rounded text-xs transition-colors";

/** "«A»", "«A» y «B»", "«A», «B» y «C»" */
function quoteAll(texts: string[]): string {
  const quoted = texts.map((text) => `«${text}»`);
  const last = quoted.pop() ?? "";
  return quoted.length > 0 ? `${quoted.join(", ")} y ${last}` : last;
}

/** The checklist of a task day: add, check, edit and delete tasks, all in one view.
 *  Each action is stored right away (taskDay.ts) and none waits for the previous one. */
export function TaskCapture({ items, color, unsaved, onTakeUnsaved, actions }: TaskCaptureProps) {
  // What the user typed in the new task field; null while they haven't: then it shows the
  // first task that couldn't be saved, if any.
  const [typed, setTyped] = useState<string | null>(null);
  const newText = typed ?? unsaved[0]?.text ?? "";
  // `returned`: the edit couldn't be saved and its text came back by itself.
  const [edit, setEdit] = useState<{ id: string; text: string; returned?: boolean } | null>(null);
  const newItemRef = useRef<HTMLInputElement>(null);

  const takeUnsaved = () => {
    if (typed === null && unsaved[0]) onTakeUnsaved(unsaved[0].id);
  };

  const addItem = () => {
    const text = newText.trim();
    if (!text) return;
    takeUnsaved();
    setTyped(null);
    void actions.addTask(text);
    newItemRef.current?.focus();
  };

  const saveEdit = async () => {
    const text = edit?.text.trim();
    if (!edit || !text) return;
    const { id } = edit;
    setEdit(null);
    if (items.some((item) => item.id === id && item.text === text)) return;
    // Not over another edit started meanwhile.
    if (!(await actions.renameTask(id, text))) setEdit((e) => e ?? { id, text, returned: true });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <input
          ref={newItemRef}
          type="text"
          value={newText}
          onChange={(e) => {
            takeUnsaved();
            setTyped(e.target.value);
          }}
          onBlur={() => {
            if (typed === "") setTyped(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) addItem();
          }}
          placeholder="Añade una tarea…"
          aria-label="Nueva tarea"
          className={`px-3 py-2 ${inputClass}`}
        />
        <button
          onClick={addItem}
          aria-label="Agregar tarea"
          className="shrink-0 px-3 py-2 pointer-coarse:min-w-10 pointer-coarse:min-h-10 rounded-md text-sm font-medium bg-violet-500/20 text-violet-300 hover:bg-violet-500/30 transition-colors"
        >
          +
        </button>
      </div>

      {unsaved.length > 0 && (
        <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/20 rounded-md px-3 py-2 break-words">
          {unsaved.length === 1
            ? `No se guardó ${quoteAll([unsaved[0].text])}. Agrégala de nuevo.`
            : `No se guardaron ${quoteAll(unsaved.map((task) => task.text))}. Agrégalas de nuevo, una por una.`}
        </p>
      )}

      {items.length > 0 && (
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-1">
              {edit?.id === item.id ? (
                <>
                  <input
                    type="text"
                    value={edit.text}
                    // A text that comes back must not take the focus from another field.
                    autoFocus={!edit.returned}
                    aria-label="Editar tarea"
                    onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) void saveEdit();
                      if (e.key === "Escape") {
                        // Cancels the edit only, not the whole modal.
                        e.stopPropagation();
                        setEdit(null);
                      }
                    }}
                    className={`px-2 py-1 pointer-coarse:py-2 ${inputClass}`}
                  />
                  <button
                    onClick={() => void saveEdit()}
                    aria-label="Guardar cambio"
                    className={`${iconButtonClass} text-emerald-400 hover:bg-emerald-400/10`}
                  >
                    ✓
                  </button>
                  <button
                    onClick={() => setEdit(null)}
                    aria-label="Cancelar edición"
                    className={`${iconButtonClass} text-text-muted hover:text-text-secondary hover:bg-white/5`}
                  >
                    ✕
                  </button>
                </>
              ) : (
                <>
                  {/* The box stays small; the button around it is what gets tapped. */}
                  <button
                    onClick={() => void actions.toggleTask(item.id)}
                    aria-label={item.done ? `Desmarcar: ${item.text}` : `Marcar como hecha: ${item.text}`}
                    className={`${iconButtonClass} -ml-1.5 pointer-coarse:-ml-3 hover:bg-white/5`}
                  >
                    <span
                      className="w-4 h-4 rounded border flex items-center justify-center transition-colors"
                      style={{
                        backgroundColor: item.done ? color : "transparent",
                        borderColor: item.done ? color : "rgba(255,255,255,0.2)",
                      }}
                    >
                      {item.done && (
                        <svg viewBox="0 0 10 10" fill="none" className="w-2.5 h-2.5" aria-hidden>
                          <path
                            d="M2 5.5L4 7.5L8 3"
                            stroke="white"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </span>
                  </button>
                  <span
                    onClick={() => void actions.toggleTask(item.id)}
                    className={`min-w-0 flex-1 break-words text-sm cursor-pointer select-none transition-colors ${
                      item.done ? "line-through text-text-muted" : "text-text-primary"
                    }`}
                  >
                    {item.text}
                  </span>
                  <button
                    onClick={() => setEdit({ id: item.id, text: item.text })}
                    aria-label={`Editar «${item.text}»`}
                    className={`${iconButtonClass} text-text-muted hover:text-text-secondary hover:bg-white/5`}
                  >
                    ✎
                  </button>
                  <button
                    onClick={() => void actions.removeTask(item.id)}
                    aria-label={`Borrar «${item.text}»`}
                    className={`${iconButtonClass} text-text-muted hover:text-red-400 hover:bg-white/5`}
                  >
                    ✕
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
