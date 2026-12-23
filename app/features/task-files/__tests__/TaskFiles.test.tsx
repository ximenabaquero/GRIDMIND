import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FilesButton, TaskFiles, filesLabel } from "@/app/features/task-files/TaskFiles";
import { MAX_FILES_PER_TASK, keyFor } from "@/app/lib/taskFiles";
import type { Cell, Item, TaskFile } from "@/app/lib/types";

vi.mock("@/app/features/task-files/fileActions", () => ({ attachFile: vi.fn(), openFile: vi.fn(), removeFile: vi.fn() }));

const ME = "0b8f6f0e-3c1d-4f6a-9a55-1f2e3d4c5b6a";
const stored = (n: number, name = "informe.pdf", size = 2048): TaskFile => ({
  id: `f${n}`,
  name,
  size,
  type: "application/pdf",
  // As the server makes it: the name as the user reads it stays out of the key.
  key: keyFor(ME, `c3d2e1f0-a9b8-4c7d-8e6f-5a4b3c2d1e${String(n).padStart(2, "0")}`, name),
  at: n,
});
const task: Item = { id: "t1", text: "Leer el contrato", done: false };
const cell: Cell = { id: "uni_2026-W52_2", trackId: "uni", weekId: "2026-W52", dayIndex: 2, status: "in-progress", items: [task] };
const count = (html: string, text: string) => html.split(text).length - 1;

describe("filesLabel", () => {
  it("says what the clip does, and how many files there are", () => {
    expect(filesLabel("Leer el contrato", 0)).toBe("Adjuntar archivos a «Leer el contrato»");
    expect(filesLabel("Leer el contrato", 1)).toBe("1 archivo de «Leer el contrato»");
    expect(filesLabel("Leer el contrato", 3)).toBe("3 archivos de «Leer el contrato»");
  });
});

describe("FilesButton", () => {
  const render = (item: Item, open = false) =>
    renderToStaticMarkup(<FilesButton item={item} open={open} onToggle={() => {}} className="size-6" />);

  it("is a quiet clip on a task without files", () => {
    const html = render(task);
    expect(html).toContain('aria-label="Adjuntar archivos a «Leer el contrato»"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-files-toggle="0"');
    expect(html).toContain("text-text-muted");
    expect(html).toContain('type="button"');
  });

  it("is lit and says how many on a task that has files", () => {
    const html = render({ ...task, files: [stored(1), stored(2, "foto.png")] }, true);
    expect(html).toContain('aria-label="2 archivos de «Leer el contrato»"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('data-files-toggle="2"');
    expect(html).toContain("text-accent");
    expect(html).not.toContain("text-text-muted");
  });

  it("doesn't count what isn't a file the app wrote", () => {
    const html = render({ ...task, files: [{ ...stored(1), key: "https://evil.example.com/x.pdf" }] });
    expect(html).toContain('data-files-toggle="0"');
  });
});

describe("TaskFiles", () => {
  const render = (item: Item) => renderToStaticMarkup(<TaskFiles cell={cell} item={item} />);

  it("offers to attach a file of the kinds that can be kept, and says the limits", () => {
    const html = render(task);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Archivos de «Leer el contrato»"');
    expect(html).toContain('type="file"');
    expect(html).toContain('aria-label="Adjuntar un archivo a «Leer el contrato»"');
    expect(html).toMatch(/accept="[^"]*\.pdf[^"]*\.docx/);
    expect(html).not.toMatch(/accept="[^"]*(html|svg|exe)/);
    expect(html).toContain("Hasta 15 MB cada uno.");
    expect(html).not.toContain("<ul");
  });

  it("lists each file with its size, a way to open it and a way to take it out", () => {
    const html = render({ ...task, files: [stored(1), stored(2, "Foto del recibo.png", 1.24 * 1024 * 1024)] });
    expect(count(html, "data-task-file=")).toBe(2);
    expect(html).toContain('aria-label="Abrir «informe.pdf»"');
    expect(html).toContain('aria-label="Quitar «informe.pdf»"');
    expect(html).toContain('aria-label="Abrir «Foto del recibo.png»"');
    expect(html).toContain("2 KB");
    expect(html).toContain("1,2 MB");
    // A file is a button of the app, never a link: its address is asked for when it is opened.
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("amazonaws");
    expect(html).not.toContain(ME);
    // Nothing is deleted without asking, and nothing asks yet.
    expect(html).not.toContain("para siempre");
  });

  it("writes a file's name as text, whatever it has in it", () => {
    const html = render({ ...task, files: [stored(1, '<img src=x onerror="alert(1)">.pdf')] });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("stops offering once the task has all the files it can", () => {
    const html = render({ ...task, files: Array.from({ length: MAX_FILES_PER_TASK }, (_, i) => stored(i + 1)) });
    expect(count(html, "data-task-file=")).toBe(MAX_FILES_PER_TASK);
    expect(html).not.toContain('type="file"');
    expect(html).toContain(`Esta tarea ya tiene sus ${MAX_FILES_PER_TASK} archivos.`);
  });
});
