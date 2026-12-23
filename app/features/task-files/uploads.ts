import { create } from "zustand";

// The files on their way to the bucket, by task. Kept apart from the box that shows them:
// the box may close and open again, or the task change list, while one is going up, and
// whoever opens it then has to see that it is.

interface UploadsState {
  /** The names of the files going up, by task (uploadKey). */
  names: Readonly<Record<string, readonly string[]>>;
}

export const useUploads = create<UploadsState>(() => ({ names: {} }));

export const NO_UPLOADS: readonly string[] = [];

/** A task of a day. */
export const uploadKey = (cellId: string, itemId: string) => `${cellId}/${itemId}`;

export function uploadsOf(key: string): readonly string[] {
  return useUploads.getState().names[key] ?? NO_UPLOADS;
}

export function startUpload(key: string, name: string): void {
  useUploads.setState(({ names }) => ({ names: { ...names, [key]: [...(names[key] ?? NO_UPLOADS), name] } }));
}

export function endUpload(key: string, name: string): void {
  useUploads.setState(({ names }) => {
    const left = [...(names[key] ?? NO_UPLOADS)];
    const at = left.indexOf(name);
    if (at >= 0) left.splice(at, 1);
    const next = { ...names };
    if (left.length > 0) next[key] = left;
    else delete next[key];
    return { names: next };
  });
}
