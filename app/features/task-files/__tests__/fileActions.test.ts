import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_FILES_PER_TASK, MAX_FILE_BYTES, filesOf } from "@/app/lib/taskFiles";
import type { Cell, Item, TaskFile } from "@/app/lib/types";
import { attachFile, dayNow, keepsFiles, openFile, removeFile } from "@/app/features/task-files/fileActions";
import {
  TaskFilesError,
  requestDelete,
  requestOpen,
  requestUpload,
  sendToStorage,
} from "@/app/features/task-files/requestTaskFiles";
import { endUpload, startUpload, uploadKey, uploadsOf } from "@/app/features/task-files/uploads";

const store = vi.hoisted(() => ({
  editTasks: vi.fn(),
  cells: {} as Record<string, unknown>,
  /** The days with a change still on its way, over the rows just read. */
  unsaved: [] as unknown[],
  unsavedAskedWith: [] as unknown[][],
}));
vi.mock("@/app/store/gridStore", () => ({
  useGridStore: { getState: () => store },
  getNewestCell: (id: string) => store.cells[id],
  getUnsavedCells: (...asked: unknown[]) => {
    store.unsavedAskedWith.push(asked);
    return store.unsaved;
  },
}));
const readStoredCells = vi.hoisted(() => vi.fn());
vi.mock("@/app/features/scanner/storedCells", () => ({ readStoredCells }));
const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/app/store/toastStore", () => ({ toast: toasts }));
vi.mock("@/app/features/task-files/requestTaskFiles", () => {
  class TaskFilesError extends Error {
    name = "TaskFilesError";
  }
  return {
    TaskFilesError,
    UPLOAD_ERROR: "No se pudo subir el archivo.",
    requestUpload: vi.fn(),
    sendToStorage: vi.fn(),
    requestOpen: vi.fn(),
    requestDelete: vi.fn(),
  };
});

const ME = "0b8f6f0e-3c1d-4f6a-9a55-1f2e3d4c5b6a";
const stored = (id: string, name = "informe.pdf"): TaskFile => ({
  id,
  name,
  size: 2048,
  type: "application/pdf",
  key: `u/${ME}/c3d2e1f0-a9b8-4c7d-8e6f-5a4b3c2d1e0${id.slice(-1)}/${name}`,
  at: 1,
});
const task: Item = { id: "t1", text: "Leer el contrato", done: false };
const other: Item = { id: "t2", text: "Enviar factura", done: false };
const cell: Cell = { id: "uni_2026-W52_2", trackId: "uni", weekId: "2026-W52", dayIndex: 2, status: "in-progress", items: [task, other] };
const picked = (name = "informe.pdf", size = 2048) => ({ name, size }) as File;

/** What the store answers: the day with the change applied. */
const saves = () =>
  store.editTasks.mockImplementation(async (day: Cell, change: (items: Item[]) => Item[]) => ({ ...day, items: change(day.items ?? []) }));
const order: string[] = [];

describe("the files of a task", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.cells = { [cell.id]: cell };
    saves();
    vi.mocked(requestUpload).mockImplementation(async () => {
      order.push("ticket");
      return { file: stored("f1"), url: "https://bucket.s3.sa-east-1.amazonaws.com/x", headers: { "Content-Type": "application/pdf" } };
    });
    vi.mocked(sendToStorage).mockImplementation(async () => void order.push("upload"));
    vi.mocked(requestDelete).mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    const mocks = [store.editTasks, toasts.error, toasts.success, readStoredCells, requestUpload, sendToStorage, requestOpen, requestDelete];
    for (const mock of mocks) vi.mocked(mock).mockReset();
    order.length = 0;
    store.unsaved = [];
    store.unsavedAskedWith = [];
  });

  describe("dayNow: the day a change is written over", () => {
    it("is the one the app has, without reading anything", async () => {
      expect(await dayNow(cell)).toBe(cell);
      expect(readStoredCells).not.toHaveBeenCalled();
    });

    it("is the stored one when the app doesn't hold it, or none when there is no such day", async () => {
      store.cells = {};
      const fresh: Cell = { ...cell, items: [other] };
      readStoredCells.mockResolvedValue(new Map([[cell.id, fresh]]));
      expect(await dayNow(cell)).toBe(fresh);
      readStoredCells.mockResolvedValue(new Map());
      expect(await dayNow(cell)).toBeNull();
    });

    // The calendar's day window saves days the grid doesn't hold: the store shows none of
    // such a change until it is stored. One made while the day was being read isn't in the
    // rows either, and writing the day from them would undo it.
    it("has the change of that day that was still on its way when it was read", async () => {
      store.cells = {};
      const read: Cell = { ...cell, items: [task] };
      const added: Item = { id: "t3", text: "Añadida mientras se leía", done: false };
      const onItsWay: Cell = { ...read, items: [task, added] };
      const otherDay: Cell = { ...cell, id: "uni_2026-W52_4", dayIndex: 4, items: [other] };
      readStoredCells.mockResolvedValue(new Map([[cell.id, read], [otherDay.id, otherDay]]));
      store.unsaved = [{ ...otherDay, items: [] }, onItsWay];
      expect(await dayNow(cell)).toBe(onItsWay);
      // Asked with every row of the week that was read, and for that week alone.
      expect(store.unsavedAskedWith).toEqual([[[read, otherDay], new Set([cell.weekId])]]);
    });

    it("a day that only exists as a change on its way is that change", async () => {
      store.cells = {};
      const firstTask: Cell = { ...cell, items: [task] };
      readStoredCells.mockResolvedValue(new Map());
      store.unsaved = [firstTask];
      expect(await dayNow(cell)).toBe(firstTask);
    });
  });

  describe("attachFile", () => {
    it("asks where to, uploads, and only then points the task at the file", async () => {
      store.editTasks.mockImplementation(async (day: Cell, change: (items: Item[]) => Item[]) => {
        order.push("save");
        return { ...day, items: change(day.items ?? []) };
      });
      const file = picked();
      expect(await attachFile(cell, task, file)).toBe(true);
      expect(order).toEqual(["ticket", "upload", "save"]);
      expect(requestUpload).toHaveBeenCalledWith("informe.pdf", 2048);
      expect(vi.mocked(sendToStorage).mock.calls[0][1]).toBe(file);
      const saved: Cell = await store.editTasks.mock.results[0].value;
      expect(filesOf(saved.items![0])).toEqual([stored("f1")]);
      expect(saved.items![1]).toBe(other);
      expect(toasts.error).not.toHaveBeenCalled();
      expect(requestDelete).not.toHaveBeenCalled();
    });

    it("says why a file can't be attached, without asking the server", async () => {
      expect(await attachFile(cell, task, picked("virus.exe"))).toBe(false);
      expect(await attachFile(cell, task, picked("vacio.pdf", 0))).toBe(false);
      expect(await attachFile(cell, task, picked("enorme.pdf", MAX_FILE_BYTES + 1))).toBe(false);
      const full = { ...task, files: Array.from({ length: MAX_FILES_PER_TASK }, (_, i) => stored(`f${i}`)) };
      expect(await attachFile(cell, full, picked())).toBe(false);
      expect(toasts.error.mock.calls.map(([message]) => message)).toEqual([
        expect.stringMatching(/tipo de archivo/),
        expect.stringMatching(/vacío/),
        expect.stringMatching(/15 MB/),
        expect.stringMatching(/hasta 8 archivos/),
      ]);
      expect(requestUpload).not.toHaveBeenCalled();
    });

    it("leaves the task alone when the upload fails, and says what the server said", async () => {
      vi.mocked(requestUpload).mockRejectedValue(new TaskFilesError("Los archivos aún no están configurados."));
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(toasts.error).toHaveBeenCalledWith("Los archivos aún no están configurados.");
      vi.mocked(requestUpload).mockResolvedValue({ file: stored("f1"), url: "https://b.s3.sa-east-1.amazonaws.com/x", headers: {} });
      vi.mocked(sendToStorage).mockRejectedValue(new Error("boom"));
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(toasts.error).toHaveBeenLastCalledWith("No se pudo subir el archivo.");
      expect(store.editTasks).not.toHaveBeenCalled();
    });

    it("keeps the uploaded file when the task couldn't be saved: the write may have gone through", async () => {
      store.editTasks.mockRejectedValue(new Error("offline"));
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/no se pudo guardar en la tarea/));
      expect(requestDelete).not.toHaveBeenCalled();
    });

    /** Something happens to the day while the file is going up. */
    const whileUploading = (change: () => void) => vi.mocked(sendToStorage).mockImplementation(async () => change());

    it("saves the day as it is once the file is up, not as it was when it was picked", async () => {
      // A save stores the whole list: starting from the old one would undo this check.
      const checked = { ...task, done: true };
      whileUploading(() => (store.cells = { [cell.id]: { ...cell, items: [checked, other] } }));
      expect(await attachFile(cell, task, picked())).toBe(true);
      const saved: Cell = await store.editTasks.mock.results[0].value;
      expect(saved.items![0]).toEqual({ ...checked, files: [stored("f1")] });
      expect(readStoredCells).not.toHaveBeenCalled();
    });

    it("reads the day as it is stored when the grid has moved to another week meanwhile", async () => {
      const fresh: Cell = { ...cell, items: [other, { ...task, text: "Leer el contrato nuevo" }] };
      whileUploading(() => (store.cells = {}));
      readStoredCells.mockResolvedValue(new Map([[cell.id, fresh]]));
      expect(await attachFile(cell, task, picked())).toBe(true);
      expect(readStoredCells).toHaveBeenCalledWith([cell.weekId]);
      expect(store.editTasks.mock.calls[0][0]).toBe(fresh);
      const saved: Cell = await store.editTasks.mock.results[0].value;
      expect(saved.items).toEqual([other, { ...task, text: "Leer el contrato nuevo", files: [stored("f1")] }]);
    });

    it("saves nothing, and deletes the upload, when that day can't be read", async () => {
      whileUploading(() => (store.cells = {}));
      readStoredCells.mockRejectedValue(new Error("offline"));
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(store.editTasks).not.toHaveBeenCalled();
      expect(requestDelete).toHaveBeenCalledWith(stored("f1").key);
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/no se pudo guardar en la tarea/));
    });

    it("deletes the upload when the task was deleted meanwhile", async () => {
      whileUploading(() => (store.cells = { [cell.id]: { ...cell, items: [other] } }));
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(store.editTasks).not.toHaveBeenCalled();
      expect(requestDelete).toHaveBeenCalledWith(stored("f1").key);
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/ya no está en ese día/));
    });

    it("deletes the upload when the save answers a day without the task", async () => {
      store.editTasks.mockResolvedValue({ ...cell, items: [other] });
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(requestDelete).toHaveBeenCalledWith(stored("f1").key);
    });

    it("doesn't delete a file that a task moved to another day took with it", async () => {
      const moved = { ...cell, id: "uni_2026-W52_3", dayIndex: 3, items: [{ ...task, files: [stored("f1")] }] };
      whileUploading(() => (store.cells = { [cell.id]: { ...cell, items: [other] }, [moved.id]: moved }));
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(requestDelete).not.toHaveBeenCalled();
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/ya no está en ese día/));
    });

    it("counts the files on their way, whichever box started them", async () => {
      const key = uploadKey(cell.id, task.id);
      for (let i = 0; i < MAX_FILES_PER_TASK; i++) startUpload(key, `f${i}.pdf`);
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/hasta 8 archivos/));
      expect(requestUpload).not.toHaveBeenCalled();
      for (let i = 0; i < MAX_FILES_PER_TASK; i++) endUpload(key, `f${i}.pdf`);
      expect(uploadsOf(key)).toEqual([]);
    });

    it("is on its way from the pick until it ends, however it ends", async () => {
      const key = uploadKey(cell.id, task.id);
      whileUploading(() => expect(uploadsOf(key)).toEqual(["informe.pdf"]));
      expect(await attachFile(cell, task, picked())).toBe(true);
      expect(uploadsOf(key)).toEqual([]);
      vi.mocked(sendToStorage).mockRejectedValue(new Error("boom"));
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(uploadsOf(key)).toEqual([]);
    });

    it("doesn't go past the limit when the task filled up while the file was on its way", async () => {
      const full = { ...task, files: Array.from({ length: MAX_FILES_PER_TASK }, (_, i) => stored(`f${i}`, `otro${i}.pdf`)) };
      vi.mocked(requestUpload).mockResolvedValue({ file: stored("f9", "nuevo.pdf"), url: "https://b.s3.sa-east-1.amazonaws.com/x", headers: {} });
      whileUploading(() => (store.cells = { [cell.id]: { ...cell, items: [full, other] } }));
      expect(await attachFile(cell, task, picked())).toBe(false);
      expect(store.editTasks).not.toHaveBeenCalled();
      expect(requestDelete).toHaveBeenCalledWith(stored("f9", "nuevo.pdf").key);
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/hasta 8 archivos/));
    });
  });

  describe("openFile", () => {
    const tab = {
      opener: {} as unknown,
      closed: false,
      close: vi.fn(),
      location: { replace: vi.fn() },
      document: { title: "", body: { textContent: "" } },
    };
    beforeEach(() => {
      tab.opener = {};
      tab.document = { title: "", body: { textContent: "" } };
      tab.closed = false;
      tab.close.mockReset();
      tab.location.replace.mockReset();
    });

    it("opens the tab inside the click, cut off from the app, and then sends it to the file", async () => {
      const open = vi.fn(() => {
        order.push("tab");
        return tab;
      });
      vi.stubGlobal("window", { open });
      vi.mocked(requestOpen).mockImplementation(async () => {
        order.push("link");
        return "https://bucket.s3.sa-east-1.amazonaws.com/signed";
      });
      const opening = openFile(stored("f1"));
      // Already open before anything is waited for: later, a browser would block it.
      expect(open).toHaveBeenCalledWith("about:blank", "_blank");
      expect(tab.opener).toBeNull();
      expect(tab.document.body.textContent).toBe("Abriendo «informe.pdf»…");
      expect(await opening).toBe(true);
      expect(order).toEqual(["tab", "link"]);
      expect(requestOpen).toHaveBeenCalledWith(stored("f1"), false);
      expect(tab.location.replace).toHaveBeenCalledWith("https://bucket.s3.sa-east-1.amazonaws.com/signed");
    });

    it("opens the file all the same in a tab that can't be written in", async () => {
      const bare = { ...tab, document: undefined };
      vi.stubGlobal("window", { open: () => bare });
      vi.mocked(requestOpen).mockResolvedValue("https://bucket.s3.sa-east-1.amazonaws.com/signed");
      expect(await openFile(stored("f1"))).toBe(true);
      expect(bare.opener).toBeNull();
    });

    it("downloads the file, and stays in the app, when there is no tab to open it in", async () => {
      const assign = vi.fn();
      vi.stubGlobal("window", { open: () => null, location: { assign } });
      vi.mocked(requestOpen).mockResolvedValue("https://bucket.s3.sa-east-1.amazonaws.com/download");
      expect(await openFile(stored("f1"))).toBe(true);
      // Asked as a download: a link that shows the file would take the app away.
      expect(requestOpen).toHaveBeenCalledWith(stored("f1"), true);
      expect(assign).toHaveBeenCalledWith("https://bucket.s3.sa-east-1.amazonaws.com/download");
      expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/«informe\.pdf» se está descargando/));
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it("says so when there is no tab and the link doesn't come either", async () => {
      const assign = vi.fn();
      vi.stubGlobal("window", { open: () => null, location: { assign } });
      vi.mocked(requestOpen).mockRejectedValue(new TaskFilesError("Ese archivo no es de tu cuenta."));
      expect(await openFile(stored("f1"))).toBe(false);
      expect(assign).not.toHaveBeenCalled();
      expect(toasts.error).toHaveBeenCalledWith("Ese archivo no es de tu cuenta.");
    });

    it("closes the empty tab when the link doesn't come", async () => {
      vi.stubGlobal("window", { open: () => tab });
      vi.mocked(requestOpen).mockRejectedValue(new TaskFilesError("Ese archivo no es de tu cuenta."));
      expect(await openFile(stored("f1"))).toBe(false);
      expect(tab.close).toHaveBeenCalled();
      expect(tab.location.replace).not.toHaveBeenCalled();
      expect(toasts.error).toHaveBeenCalledWith("Ese archivo no es de tu cuenta.");
    });

    it("goes nowhere when the user closed the tab meanwhile", async () => {
      vi.stubGlobal("window", { open: () => tab });
      vi.mocked(requestOpen).mockImplementation(async () => {
        tab.closed = true;
        return "https://bucket.s3.sa-east-1.amazonaws.com/signed";
      });
      expect(await openFile(stored("f1"))).toBe(false);
      expect(tab.location.replace).not.toHaveBeenCalled();
      expect(toasts.error).not.toHaveBeenCalled();
    });
  });

  describe("removeFile", () => {
    const withFiles: Item = { ...task, files: [stored("f1"), stored("f2", "foto.png")] };
    const day: Cell = { ...cell, items: [withFiles, other] };

    it("takes the file out of the task first, and then deletes it from the bucket", async () => {
      store.editTasks.mockImplementation(async (seen: Cell, change: (items: Item[]) => Item[]) => {
        expect(requestDelete).not.toHaveBeenCalled();
        const saved = { ...seen, items: change(seen.items ?? []) };
        store.cells = { [saved.id]: saved };
        return saved;
      });
      expect(await removeFile(day, withFiles, stored("f1"))).toBe(true);
      const saved: Cell = await store.editTasks.mock.results[0].value;
      expect(filesOf(saved.items![0])).toEqual([stored("f2", "foto.png")]);
      expect(requestDelete).toHaveBeenCalledTimes(1);
      expect(requestDelete).toHaveBeenCalledWith(stored("f1").key);
    });

    it("deletes nothing when the task couldn't be saved", async () => {
      store.editTasks.mockRejectedValue(new Error("offline"));
      expect(await removeFile(day, withFiles, stored("f1"))).toBe(false);
      expect(requestDelete).not.toHaveBeenCalled();
      expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/No se pudo quitar el archivo/));
    });

    it("keeps in the bucket a file that another task on screen still points at", async () => {
      const copy: Cell = { ...cell, id: "uni_2026-W52_3", dayIndex: 3, items: [withFiles] };
      store.editTasks.mockImplementation(async (seen: Cell, change: (items: Item[]) => Item[]) => {
        const saved = { ...seen, items: change(seen.items ?? []) };
        store.cells = { [saved.id]: saved, [copy.id]: copy };
        return saved;
      });
      expect(await removeFile(day, withFiles, stored("f1"))).toBe(true);
      expect(requestDelete).not.toHaveBeenCalled();
    });

    it("is done even if the bucket doesn't answer: the task no longer points at it", async () => {
      vi.mocked(requestDelete).mockRejectedValue(new TaskFilesError("No se pudo borrar."));
      store.cells = {};
      expect(await removeFile(day, withFiles, stored("f1"))).toBe(true);
      await Promise.resolve();
      expect(toasts.error).not.toHaveBeenCalled();
    });
  });

  describe("keepsFiles", () => {
    it("lets a task without files be deleted, and says nothing", () => {
      expect(keepsFiles(task)).toBe(false);
      expect(keepsFiles(undefined)).toBe(false);
      expect(keepsFiles({ ...task, files: [] })).toBe(false);
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it("stops the deletion of a task with files, and says how many it has", () => {
      expect(keepsFiles({ ...task, files: [stored("f1")] })).toBe(true);
      expect(toasts.error).toHaveBeenLastCalledWith("«Leer el contrato» tiene 1 archivo. Quítalo antes de borrar la tarea.");
      expect(keepsFiles({ ...task, files: [stored("f1"), stored("f2")] })).toBe(true);
      expect(toasts.error).toHaveBeenLastCalledWith("«Leer el contrato» tiene 2 archivos. Quítalos antes de borrar la tarea.");
    });
  });
});
