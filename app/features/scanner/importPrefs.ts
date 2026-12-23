import { cleanAssigneeName } from "./importPayload";

// What the «WORD / TEXTO» tab remembers between meetings, on this device only:
// the track the tasks went to and whose tasks were kept. Never the document.

export const IMPORT_PREFS_KEY = "gridmind-import-prefs-v1";

export interface ImportPrefs {
  /** The track chosen last time, or null for «Automático». It may no longer exist. */
  trackId: string | null;
  /** The name written in «Solo tareas de», or "". */
  assignee: string;
}

const NO_PREFS: ImportPrefs = { trackId: null, assignee: "" };

/** This device's storage, or null where there is none or it is blocked. */
export function deviceStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The preferences saved last time. Anything unreadable (nothing saved, storage
 *  blocked, a value from another version) is the default. */
export function readImportPrefs(storage: Pick<Storage, "getItem"> | null | undefined): ImportPrefs {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(IMPORT_PREFS_KEY) ?? "null");
    if (typeof saved !== "object" || saved === null) return NO_PREFS;
    const { trackId, assignee } = saved as Record<string, unknown>;
    return {
      trackId: typeof trackId === "string" && trackId !== "" ? trackId : null,
      assignee: cleanAssigneeName(assignee),
    };
  } catch {
    return NO_PREFS;
  }
}

/** Saves them for the next meeting. A storage that refuses (private mode, full) is ignored. */
export function saveImportPrefs(storage: Pick<Storage, "setItem"> | null | undefined, prefs: ImportPrefs): void {
  try {
    storage?.setItem(
      IMPORT_PREFS_KEY,
      JSON.stringify({ trackId: prefs.trackId, assignee: cleanAssigneeName(prefs.assignee) })
    );
  } catch {
    // Nothing to do: the next meeting just starts from the defaults.
  }
}
