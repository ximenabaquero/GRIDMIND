"use client";
import { useRef, useState } from "react";
import type { Item } from "@/app/lib/types";
import { nanoid } from "@/app/lib/nanoid";

interface TaskCaptureProps {
  items: Item[];
  onChange: (items: Item[]) => void;
  /** The track's color, for checked items. */
  color: string;
  /** Shown while the list is empty. */
  emptyHint?: string | null;
}

const inputClass =
  "bg-bg-elevated border border-border rounded-md text-sm text-text-primary placeholder-text-muted outline-none focus:border-violet-500 transition-colors";
const iconButtonClass = "text-xs px-2 py-1 rounded transition-colors";

/** The checklist of a task cell: add, check, edit and delete items, all in
 *  one view (nothing is saved until the activity is). */
export function TaskCapture({ items, onChange, color, emptyHint }: TaskCaptureProps) {
  const [newItemText, setNewItemText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const newItemRef = useRef<HTMLInputElement>(null);

  const addItem = () => {
    const text = newItemText.trim();
    if (!text) return;
    onChange([...items, { id: nanoid(), text, done: false }]);
    setNewItemText("");
    newItemRef.current?.focus();
  };

  const toggleItem = (id: string) =>
    onChange(
      items.map((item) =>
        item.id === id
          ? { ...item, done: !item.done, completedAt: !item.done ? Date.now() : undefined }
          : item
      )
    );

  const removeItem = (id: string) => onChange(items.filter((item) => item.id !== id));

  const startEdit = (item: Item) => {
    setEditingId(item.id);
    setEditText(item.text);
  };
  const cancelEdit = () => {
    setEditingId(null);
    setEditText("");
  };
  const saveEdit = () => {
    const text = editText.trim();
    if (!text) return;
    onChange(items.map((item) => (item.id === editingId ? { ...item, text } : item)));
    cancelEdit();
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <input
          ref={newItemRef}
          type="text"
          value={newItemText}
          onChange={(e) => setNewItemText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") addItem();
          }}
          placeholder="Añade una tarea…"
          aria-label="Nueva tarea"
          className={`flex-1 px-3 py-2 ${inputClass}`}
        />
        <button
          onClick={addItem}
          aria-label="Agregar tarea"
          className="px-3 py-2 rounded-md text-sm font-medium bg-violet-500/20 text-violet-300 hover:bg-violet-500/30 transition-colors"
        >
          +
        </button>
      </div>

      {items.length === 0 && emptyHint && <p className="text-sm text-text-muted">{emptyHint}</p>}

      {items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              {editingId === item.id ? (
                <>
                  <div className="shrink-0 w-4" />
                  <input
                    type="text"
                    value={editText}
                    autoFocus
                    aria-label="Editar tarea"
                    onChange={(e) => setEditText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveEdit();
                      if (e.key === "Escape") {
                        // Cancels the edit only, not the whole modal.
                        e.stopPropagation();
                        cancelEdit();
                      }
                    }}
                    className={`flex-1 px-2 py-1 ${inputClass}`}
                  />
                  <button
                    onClick={saveEdit}
                    aria-label="Guardar cambio"
                    className={`${iconButtonClass} text-emerald-400 hover:bg-emerald-400/10`}
                  >
                    ✓
                  </button>
                </>
              ) : (
                <>
                  <button
                    role="checkbox"
                    aria-checked={item.done}
                    aria-label={item.text}
                    onClick={() => toggleItem(item.id)}
                    className="shrink-0 w-4 h-4 rounded border flex items-center justify-center transition-colors"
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
                  </button>
                  <span
                    onClick={() => toggleItem(item.id)}
                    className={`flex-1 text-sm cursor-pointer select-none transition-colors ${
                      item.done ? "line-through text-text-muted" : "text-text-primary"
                    }`}
                  >
                    {item.text}
                  </span>
                  <button
                    onClick={() => startEdit(item)}
                    aria-label={`Editar «${item.text}»`}
                    className={`${iconButtonClass} text-text-muted hover:text-text-secondary`}
                  >
                    ✎
                  </button>
                  <button
                    onClick={() => removeItem(item.id)}
                    aria-label={`Borrar «${item.text}»`}
                    className={`${iconButtonClass} text-text-muted hover:text-red-400`}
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
