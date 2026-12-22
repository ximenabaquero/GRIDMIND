"use client";
import { useRef, useState, type RefObject } from "react";
import type { Cell, Item, Track } from "@/app/lib/types";
import { countPendingItems } from "@/app/lib/cellStatus";
import { useGridStore } from "@/app/store/gridStore";
import { useUIStore } from "@/app/store/uiStore";
import { toast } from "@/app/store/toastStore";
import { describeRecord } from "./activityLogic";
import { ConfirmPanel } from "./ConfirmPanel";

const UNMARK_ERROR = "No se pudo desmarcar el día. Revisa tu conexión e inténtalo de nuevo.";

interface UnmarkDayOptions {
  track: Track;
  /** The cell as stored now. */
  stored: Cell;
  /** The checklist as edited in the modal, so nothing typed there is lost
   *  (task tracks only). */
  items?: Item[];
}

/** "Desmarcar día" in the activity modal: takes back a completed day. With a saved
 *  session or notes it asks first whether to keep them (`confirming`, UnmarkDayConfirm
 *  replaces the actions); otherwise it does it right away. */
export function useUnmarkDay({ track, stored, items }: UnmarkDayOptions) {
  const unmarkCell = useGridStore((s) => s.unmarkCell);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  // Guards against a second save while one is in flight (double click).
  const savingRef = useRef(false);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const record = describeRecord(track, stored);

  const unmark = async (clearRecord: boolean) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setConfirming(false);
    try {
      await unmarkCell(track.id, stored.dayIndex, { items, clearRecord });
      const unchecked = !!items?.length && countPendingItems(items) === 0; // see unmarkDay
      const done = clearRecord ? "Día desmarcado y registro borrado." : "Día desmarcado.";
      toast.success(unchecked ? `${done} Sus tareas siguen en la lista, sin marcar.` : done);
      // The user may have closed this modal meanwhile, and even opened another one.
      const { modal, closeModal } = useUIStore.getState();
      if (modal?.kind === "activity" && modal.cell.id === stored.id) closeModal();
    } catch (err: unknown) {
      console.error("[ActivityModal] Failed to unmark the day", err);
      toast.error(UNMARK_ERROR);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return {
    confirming,
    saving,
    primaryRef,
    triggerRef,
    row: {
      saving,
      triggerRef,
      onUnmark: () => (record.length > 0 ? setConfirming(true) : void unmark(false)),
    },
    confirm: {
      record,
      primaryRef,
      onKeep: () => void unmark(false),
      onErase: () => void unmark(true),
      onBack: () => setConfirming(false),
    },
  };
}

interface UnmarkDayRowProps {
  saving: boolean;
  /** An activity save is in flight. */
  disabled: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onUnmark: () => void;
}

/** Below the actions of a completed day: says it is completed, and takes it back. */
export function UnmarkDayRow({ saving, disabled, triggerRef, onUnmark }: UnmarkDayRowProps) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
      <span className="text-xs text-emerald-400">✓ Día completado</span>
      {/* Not `disabled` while saving: it would lose the focus. */}
      <button
        ref={triggerRef}
        onClick={onUnmark}
        disabled={disabled}
        aria-disabled={saving}
        className="shrink-0 px-2 py-1.5 pointer-coarse:min-h-10 rounded-md text-xs font-medium text-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {saving ? "Desmarcando…" : "Desmarcar día"}
      </button>
    </div>
  );
}

interface UnmarkDayConfirmProps {
  /** What the day has saved, already worded (describeRecord). */
  record: string[];
  primaryRef: RefObject<HTMLButtonElement | null>;
  onKeep: () => void;
  onErase: () => void;
  onBack: () => void;
}

/** Asked before unmarking a day with a saved session or notes. Rendered in place of
 *  the modal actions. Erasing the record is never the default answer. */
export function UnmarkDayConfirm({ record, primaryRef, onKeep, onErase, onBack }: UnmarkDayConfirmProps) {
  return (
    <ConfirmPanel
      title="¿Desmarcar este día?"
      description={`Tiene guardado: ${record.join(" · ")}. Puedes conservar ese registro o borrarlo.`}
      primary={{ label: "Desmarcar y conservar el registro", onClick: onKeep }}
      primaryRef={primaryRef}
      secondary={{ label: "Desmarcar y borrar", onClick: onErase, tone: "danger" }}
      cancel={{ label: "Cancelar", onClick: onBack }}
    />
  );
}
