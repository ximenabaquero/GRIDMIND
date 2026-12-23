import { describe, expect, it, vi } from "vitest";
import { IMPORT_PREFS_KEY, readImportPrefs, saveImportPrefs } from "@/app/features/scanner/importPrefs";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("the preferences of «WORD / TEXTO»", () => {
  it("start as «Automático» and nobody", () => {
    expect(readImportPrefs(fakeStorage())).toEqual({ trackId: null, assignee: "" });
    expect(readImportPrefs(null)).toEqual({ trackId: null, assignee: "" });
    expect(readImportPrefs(undefined)).toEqual({ trackId: null, assignee: "" });
  });

  it("come back as they were saved", () => {
    const storage = fakeStorage();
    saveImportPrefs(storage, { trackId: "ximka", assignee: "  Ximena \n" });
    expect(readImportPrefs(storage)).toEqual({ trackId: "ximka", assignee: "Ximena" });
    saveImportPrefs(storage, { trackId: null, assignee: "" });
    expect(readImportPrefs(storage)).toEqual({ trackId: null, assignee: "" });
  });

  it("keep only the track and the name, never a document", () => {
    const storage = fakeStorage();
    saveImportPrefs(storage, { trackId: "ximka", assignee: "Ximena" });
    expect([...storage.values.keys()]).toEqual([IMPORT_PREFS_KEY]);
    expect(JSON.parse(storage.values.get(IMPORT_PREFS_KEY)!)).toEqual({ trackId: "ximka", assignee: "Ximena" });
  });

  it("ignore what they can't read", () => {
    for (const saved of ["", "no es json", "null", "7", '"texto"', "[]", '{"trackId":5,"assignee":{}}', '{"trackId":""}']) {
      expect(readImportPrefs(fakeStorage({ [IMPORT_PREFS_KEY]: saved }))).toEqual({ trackId: null, assignee: "" });
    }
  });

  it("survive a storage that refuses to read or to write", () => {
    const broken = {
      getItem: vi.fn(() => {
        throw new DOMException("denied", "SecurityError");
      }),
      setItem: vi.fn(() => {
        throw new DOMException("full", "QuotaExceededError");
      }),
    };
    expect(readImportPrefs(broken)).toEqual({ trackId: null, assignee: "" });
    expect(() => saveImportPrefs(broken, { trackId: "uni", assignee: "Ana" })).not.toThrow();
    expect(() => saveImportPrefs(null, { trackId: "uni", assignee: "Ana" })).not.toThrow();
  });
});
