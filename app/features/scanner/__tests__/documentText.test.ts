import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_DOCUMENT_BYTES,
  decodeTextFile,
  documentKind,
  extractDocxText,
  htmlToPlainText,
  readDocumentFile,
} from "@/app/features/scanner/documentText";
import type { DocumentFile } from "@/app/features/scanner/documentText";
import { ScanError } from "@/app/features/scanner/scanError";
import { makeDocx, makeZip, paragraph, table } from "./makeDocx";

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const fileOf = (name: string, data: ArrayBuffer, size = data.byteLength): DocumentFile => ({
  name,
  size,
  arrayBuffer: () => Promise.resolve(data),
});

const MINUTES = makeDocx(
  [
    paragraph("Reunión de seguimiento, 21 de diciembre"),
    paragraph("Asistentes: Ximena, Camilo & Laura"),
    table([
      ["Tarea", "Responsable", "Fecha"],
      ["Enviar el informe de ventas", "Ximena", "jueves"],
      ["Revisar el contrato <borrador>", "", "mañana"],
    ]),
    paragraph("Llamar al proveedor", { strike: true }),
  ].join("")
);

describe("documentKind", () => {
  it("tells a Word document from a text file by the name", () => {
    expect(documentKind("Minuta 21-12.DOCX")).toBe("docx");
    expect(documentKind("notas.txt")).toBe("text");
    expect(documentKind("acta.md")).toBe("text");
    expect(documentKind("acta.markdown ")).toBe("text");
  });

  it("knows no other kind", () => {
    for (const name of ["viejo.doc", "foto.png", "informe.pdf", "sin extension", "docx", ""]) {
      expect(documentKind(name)).toBeNull();
    }
  });
});

describe("htmlToPlainText", () => {
  it("gives a line to each paragraph, heading and list item", () => {
    const html = "<h1>Acta</h1><p>Primer  párrafo\ncon <strong>negrita</strong>.</p><ul><li>Uno</li><li>Dos<ul><li>Dos A</li></ul></li></ul><p></p><p>Fin</p>";
    expect(htmlToPlainText(html)).toBe("Acta\nPrimer párrafo con negrita.\n- Uno\n- Dos\n- Dos A\nFin");
  });

  it("keeps each table row in one line, with its empty cells in place", () => {
    const html =
      "<table><thead><tr><th><p>Tarea</p></th><th><p>Quién</p></th><th><p>Cuándo</p></th></tr></thead>" +
      "<tr><td><p>Enviar informe</p><p>con anexos</p></td><td></td><td><p>jueves</p></td></tr>" +
      "<tr><td></td><td></td><td></td></tr></table><p>Después</p>";
    expect(htmlToPlainText(html)).toBe("Tarea | Quién | Cuándo\nEnviar informe con anexos | | jueves\nDespués");
  });

  it("reads a table inside a cell as part of that cell", () => {
    const html = "<table><tr><td><p>A</p><table><tr><td>x</td><td>y</td></tr></table></td><td>B</td></tr></table>";
    expect(htmlToPlainText(html)).toBe("A x | y | B");
  });

  it("starts a line at a line break, marks what is struck through and decodes the entities", () => {
    expect(htmlToPlainText("<p>Uno<br />Dos</p><p><s>Hecha</s> &amp; lista &lt;ya&gt; &quot;sí&quot; &#243;&#x1F600;&nbsp;fin &raro;</p>")).toBe(
      'Uno\nDos\n~~Hecha~~ & lista <ya> "sí" ó😀 fin &raro;'
    );
  });

  it("drops the pictures and the tags it doesn't know, never their text", () => {
    expect(htmlToPlainText('<p><img src="" alt="logo" /><a href="https://example.test">enlace</a> <sup>1</sup></p>')).toBe("enlace 1");
    expect(htmlToPlainText("")).toBe("");
  });
});

describe("extractDocxText", () => {
  it("reads the paragraphs and the tables of a real .docx", async () => {
    await expect(extractDocxText(MINUTES)).resolves.toBe(
      [
        "Reunión de seguimiento, 21 de diciembre",
        "Asistentes: Ximena, Camilo & Laura",
        "Tarea | Responsable | Fecha",
        "Enviar el informe de ventas | Ximena | jueves",
        "Revisar el contrato <borrador> | | mañana",
        "~~Llamar al proveedor~~",
      ].join("\n")
    );
  });
});

describe("decodeTextFile", () => {
  it("reads UTF-8, with or without its mark", () => {
    expect(decodeTextFile(bytes("Reunión: año nuevo"))).toBe("Reunión: año nuevo");
    expect(decodeTextFile(new Uint8Array([0xef, 0xbb, 0xbf, 0x48, 0x6f, 0x6c, 0x61]).buffer)).toBe("Hola");
  });

  it("reads the Windows encoding of an old file, and UTF-16 when it says so", () => {
    // "Año" in Windows-1252: its ñ alone is not UTF-8.
    expect(decodeTextFile(new Uint8Array([0x41, 0xf1, 0x6f]).buffer)).toBe("Año");
    expect(decodeTextFile(new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0xf1, 0x00]).buffer)).toBe("Añ");
    expect(decodeTextFile(new Uint8Array([0xfe, 0xff, 0x00, 0x41, 0x00, 0xf1]).buffer)).toBe("Añ");
  });
});

describe("readDocumentFile", () => {
  const logged = vi.fn();
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(logged);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    logged.mockReset();
  });

  const expectError = async (file: DocumentFile, message: RegExp) => {
    const error = await readDocumentFile(file).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ScanError);
    expect((error as ScanError).message).toMatch(message);
  };

  it("returns the text of a Word document, clean", async () => {
    const text = await readDocumentFile(fileOf("Minuta.docx", MINUTES));
    expect(text).toContain("Enviar el informe de ventas | Ximena | jueves");
    expect(text.split("\n")).toHaveLength(6);
  });

  it("returns the text of a .txt or .md file, with its line breaks tidied", async () => {
    await expect(readDocumentFile(fileOf("notas.txt", bytes("  Uno\r\n\r\n\r\n\r\nDos \t \r\n")))).resolves.toBe("Uno\n\nDos");
    await expect(readDocumentFile(fileOf("acta.md", bytes("# Acta\n- [ ] Enviar")))).resolves.toBe("# Acta\n- [ ] Enviar");
  });

  it("refuses the formats it can't read, before reading them", async () => {
    const read = vi.fn(() => Promise.resolve(bytes("x")));
    await expectError({ name: "viejo.doc", size: 10, arrayBuffer: read }, /\.doc.*no sirve.*\.docx/);
    await expectError({ name: "informe.pdf", size: 10, arrayBuffer: read }, /formato no sirve.*\.docx.*\.txt.*\.md/);
    expect(read).not.toHaveBeenCalled();
  });

  it("refuses a file over 2 MB without reading it", async () => {
    const read = vi.fn(() => Promise.resolve(MINUTES));
    await expectError({ name: "enorme.docx", size: MAX_DOCUMENT_BYTES + 1, arrayBuffer: read }, /más de 2 MB/);
    await expectError({ name: "enorme.txt", size: MAX_DOCUMENT_BYTES + 1, arrayBuffer: read }, /más de 2 MB/);
    expect(read).not.toHaveBeenCalled();
    // Exactly at the limit it is read.
    await expect(readDocumentFile(fileOf("justo.txt", bytes("Hola"), MAX_DOCUMENT_BYTES))).resolves.toBe("Hola");
  });

  it("explains a .docx that isn't one", async () => {
    // Some other file renamed, and a zip without a document inside.
    await expectError(fileOf("falso.docx", bytes("esto es texto, no un zip")), /no es un documento de Word válido/);
    await expectError(fileOf("vacio.docx", makeZip({ "hola.txt": "hola" })), /no es un documento de Word válido/);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it("explains a file without text, and one that can't be read", async () => {
    await expectError(fileOf("blanco.txt", bytes("  \n\n \t ")), /no tiene texto/);
    await expectError(fileOf("blanco.docx", makeDocx(paragraph("   "))), /no tiene texto/);
    await expectError({ name: "roto.txt", size: 4, arrayBuffer: () => Promise.reject(new Error("NotReadableError")) }, /No se pudo leer el documento/);
  });
});
