import { describe, expect, it } from "vitest";
import {
  FILE_ACCEPT,
  MAX_FILE_BYTES,
  MAX_NAME_LENGTH,
  checkFile,
  cleanName,
  extensionOf,
  filesOf,
  isUserId,
  keyFor,
  ownsKey,
  showsInline,
  sizeWords,
  typeOfName,
  withFile,
  withoutFile,
} from "@/app/lib/taskFiles";
import type { Item, TaskFile } from "@/app/lib/types";

const ME = "0b8f6f0e-3c1d-4f6a-9a55-1f2e3d4c5b6a";
const OTHER = "7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const ID = "c3d2e1f0-a9b8-4c7d-8e6f-5a4b3c2d1e0f";

const file = (id: string, name = "informe.pdf"): TaskFile => ({
  id,
  name,
  size: 2048,
  type: "application/pdf",
  key: keyFor(ME, ID, name),
  at: 1,
});

describe("what can be attached", () => {
  it("reads the extension whatever its case", () => {
    expect(extensionOf("Informe.PDF")).toBe("pdf");
    expect(extensionOf("a.b.c.docx")).toBe("docx");
    expect(extensionOf("sin-extension")).toBe("");
    expect(extensionOf(".oculto")).toBe("");
    expect(extensionOf("termina.")).toBe("");
  });

  it("takes the type from the name, and only for the kinds it knows", () => {
    expect(typeOfName("informe.pdf")).toBe("application/pdf");
    expect(typeOfName("foto.JPG")).toBe("image/jpeg");
    expect(typeOfName("acta.docx")).toMatch(/wordprocessingml/);
    for (const name of ["virus.exe", "pagina.html", "dibujo.svg", "guion.js", "constructor", "x.__proto__", "nada"]) {
      expect(typeOfName(name), name).toBeNull();
    }
  });

  it("offers the file field the same kinds", () => {
    expect(FILE_ACCEPT.split(",")).toContain(".pdf");
    expect(FILE_ACCEPT.split(",")).toContain(".docx");
    expect(FILE_ACCEPT).not.toMatch(/html|svg|exe/);
  });

  it("only shows in the browser what a browser shows safely", () => {
    expect(showsInline("application/pdf")).toBe(true);
    expect(showsInline("image/png")).toBe(true);
    expect(showsInline(typeOfName("acta.docx")!)).toBe(false);
    expect(showsInline("application/zip")).toBe(false);
  });

  it("says why a file can't be attached", () => {
    expect(checkFile({ name: "informe.pdf", size: 10 })).toBeNull();
    expect(checkFile({ name: "informe.pdf", size: MAX_FILE_BYTES })).toBeNull();
    expect(checkFile({ name: "informe.pdf", size: MAX_FILE_BYTES + 1 })).toMatch(/más de 15 MB/);
    expect(checkFile({ name: "informe.pdf", size: 0 })).toMatch(/vacío/);
    expect(checkFile({ name: "informe.pdf", size: Number.NaN })).toMatch(/vacío/);
    expect(checkFile({ name: "virus.exe", size: 10 })).toMatch(/tipo de archivo/);
  });
});

describe("names and keys", () => {
  it("keeps a name without folders, control characters or extra spaces", () => {
    expect(cleanName("C:\\Users\\yo\\Documentos\\Informe  final.pdf")).toBe("Informe final.pdf");
    expect(cleanName("../../etc/passwd")).toBe("passwd");
    expect(cleanName("a\u0000b\r\nc.pdf")).toBe("abc.pdf");
    expect(cleanName("   ")).toBe("archivo");
    expect(cleanName("carpeta/")).toBe("archivo");
  });

  it("shortens a long name but keeps its extension", () => {
    const name = cleanName(`${"a".repeat(300)}.pdf`);
    expect(name).toHaveLength(MAX_NAME_LENGTH);
    expect(name.endsWith(".pdf")).toBe(true);
    expect(cleanName("b".repeat(300))).toHaveLength(MAX_NAME_LENGTH);
    // What follows the last dot of a long sentence isn't an extension.
    expect(Array.from(cleanName(`Acta. ${"c".repeat(300)}`))).toHaveLength(MAX_NAME_LENGTH);
  });

  it("never leaves half a character in a name", () => {
    // Cut where an emoji falls: it goes whole, or it doesn't go.
    const name = cleanName(`a${"😀".repeat(200)}.pdf`);
    expect(name.isWellFormed()).toBe(true);
    expect(Array.from(name)).toHaveLength(MAX_NAME_LENGTH);
    expect(name.endsWith(".pdf")).toBe(true);
    // Half of one that came that way.
    expect(cleanName("in\ud83dforme\ude00.pdf")).toBe("informe.pdf");
    expect(cleanName("\ud800")).toBe("archivo");
    expect(() => encodeURIComponent(cleanName("\ud800.pdf"))).not.toThrow();
  });

  it("builds a key under its owner with nothing but safe characters", () => {
    expect(keyFor(ME, ID, "Informe final.pdf")).toBe(`u/${ME}/${ID}/Informe_final.pdf`);
    expect(keyFor(ME, ID, "Año 2026 (versión final).PDF")).toBe(`u/${ME}/${ID}/Ano_2026_version_final.pdf`);
    expect(keyFor(ME, ID, "日本語.pdf")).toBe(`u/${ME}/${ID}/archivo.pdf`);
    expect(keyFor(ME, ID, `${"x".repeat(200)}.pdf`).length).toBeLessThan(180);
    for (const name of ["Informe final.pdf", "..pdf", "a/b.pdf", "%2e%2e.pdf", "ñ.pdf", `${"x".repeat(300)}.docx`]) {
      expect(ownsKey(ME, keyFor(ME, ID, name)), name).toBe(true);
    }
  });

  it("builds a key with nothing but safe characters whatever the name is", () => {
    for (const name of ["a.b c/d", "nota", "x.<script>", "..", ".", "", "a.pdf\n", "foto.JPEG?x=1"]) {
      expect(keyFor(ME, ID, name), name).toMatch(new RegExp(`^u/${ME}/${ID}/[A-Za-z0-9_-]{1,80}(\\.[a-z0-9]{1,5})?$`));
    }
  });

  it("only owns the keys under its own folder", () => {
    expect(ownsKey(ME, `u/${ME}/${ID}/informe.pdf`)).toBe(true);
    expect(ownsKey(OTHER, `u/${ME}/${ID}/informe.pdf`)).toBe(false);
    expect(ownsKey(ME, `u/${ME}/${ID}/../../${OTHER}/informe.pdf`)).toBe(false);
    expect(ownsKey(ME, `u/${ME}/${ID}/a/b.pdf`)).toBe(false);
    expect(ownsKey(ME, `u/${ME}/informe.pdf`)).toBe(false);
    expect(ownsKey(ME, `u/${ME}/${ID}/informe.pdf\n`)).toBe(false);
    // Nothing keyFor would never write.
    for (const last of ["..", ".", "informe", ".pdf", "informe.", "informe.PDF", "a.b.pdf", "informe.pdf.", `${"x".repeat(81)}.pdf`, "x.abcdef"]) {
      expect(ownsKey(ME, `u/${ME}/${ID}/${last}`), last).toBe(false);
    }
    expect(ownsKey(ME, undefined)).toBe(false);
    expect(ownsKey("not-an-id", "u/not-an-id/x/informe.pdf")).toBe(false);
  });

  it("knows what a user id looks like", () => {
    expect(isUserId(ME)).toBe(true);
    expect(isUserId(ME.toUpperCase())).toBe(false);
    expect(isUserId(`${ME}/..`)).toBe(false);
    expect(isUserId(undefined)).toBe(false);
  });
});

describe("the files of a task", () => {
  const tasks: Item[] = [
    { id: "a", text: "Leer el contrato", done: false },
    { id: "b", text: "Enviar factura", done: true, completedAt: 5, files: [file("f1")] },
  ];

  it("reads the list, leaving out what isn't a file the app wrote", () => {
    expect(filesOf(tasks[0])).toEqual([]);
    expect(filesOf(tasks[1])).toEqual([file("f1")]);
    expect(filesOf({ files: "x" })).toEqual([]);
    expect(filesOf({ files: [null, 3, {}, { ...file("f2"), key: "https://evil.example.com/x.pdf" }, file("f3")] })).toEqual([file("f3")]);
  });

  it("attaches a file to its task and to no other, without changing the rest of it", () => {
    const next = withFile(tasks, "a", file("f9"));
    expect(next[0]).toEqual({ id: "a", text: "Leer el contrato", done: false, files: [file("f9")] });
    expect(next[1]).toBe(tasks[1]);
    expect(tasks[0].files).toBeUndefined();
    expect(withFile(tasks, "b", file("f2"))[1]).toEqual({ ...tasks[1], files: [file("f1"), file("f2")] });
    // The same file twice stays once.
    expect(filesOf(withFile(tasks, "b", file("f1"))[1])).toHaveLength(1);
    expect(withFile(tasks, "gone", file("f9"))).toEqual(tasks);
  });

  it("takes a file out, and leaves no empty list behind", () => {
    const two = withFile(tasks, "b", file("f2"));
    expect(filesOf(withoutFile(two, "b", "f1")[1])).toEqual([file("f2")]);
    const none = withoutFile(tasks, "b", "f1")[1];
    expect(none).toEqual({ id: "b", text: "Enviar factura", done: true, completedAt: 5 });
    expect("files" in none).toBe(false);
    expect(withoutFile(tasks, "a", "f1")[0]).toEqual(tasks[0]);
  });

  it("writes a size as people read it", () => {
    expect(sizeWords(10)).toBe("1 KB");
    expect(sizeWords(340 * 1024)).toBe("340 KB");
    expect(sizeWords(1.24 * 1024 * 1024)).toBe("1,2 MB");
    expect(sizeWords(MAX_FILE_BYTES)).toBe("15,0 MB");
  });
});
