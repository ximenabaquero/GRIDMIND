import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Track } from "@/app/lib/types";
import { MAX_IMPORT_CHARS } from "@/app/features/scanner/importPayload";
import {
  AUTO_TRACK,
  EXTRACT_BUTTON,
  TEXT_FILE_HINT,
  TEXT_PICK_STATUS,
  TEXT_PRIVACY,
  TEXT_READING_STATUS,
  TextSource,
  countImportText,
} from "@/app/features/scanner/TextSource";

const trackOf = (id: string, name: string): Track => ({
  id, name, color: "#3B82F6", icon: "📚", weeklyTarget: 5, createdAt: 0, order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
});
const tracks = [trackOf("uni", "Universidad"), trackOf("ximka", "XIMKA")];

type Props = Parameters<typeof TextSource>[0];
const render = (changes: Partial<Props> = {}) =>
  renderToStaticMarkup(
    <TextSource
      tracks={tracks}
      text=""
      fileName={null}
      readingFile={false}
      fileError={null}
      trackId={null}
      assignee=""
      busy={false}
      onText={() => {}}
      onFile={() => {}}
      onTrack={() => {}}
      onAssignee={() => {}}
      onExtract={() => {}}
      {...changes}
    />
  );
/** The opening tag of the first element of that kind. */
const tag = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`))?.[0] ?? "";
const extractButton = (html: string) => html.match(/<button\b[^>]*>[^<]*<\/button>/)?.[0] ?? "";

describe("countImportText", () => {
  it("counts the text as it would be sent, and says when part of it would be left out", () => {
    expect(countImportText("")).toEqual({ length: 0, over: false });
    expect(countImportText("  Uno \r\n\r\n\r\n\r\n Dos  ")).toEqual({ length: 8, over: false });
    expect(countImportText("a".repeat(MAX_IMPORT_CHARS))).toEqual({ length: MAX_IMPORT_CHARS, over: false });
    expect(countImportText("a".repeat(MAX_IMPORT_CHARS + 1))).toEqual({ length: MAX_IMPORT_CHARS + 1, over: true });
  });
});

describe("TextSource", () => {
  it("keeps the order of the page whatever its width: the file, the text, where and whose, what is sent, the button", () => {
    const html = render({ text: "Enviar el informe", fileError: "Ese archivo pesa más de 2 MB." });
    const order = ['type="file"', 'role="alert"', "<textarea", "caracteres", "Track destino", "Solo tareas de:", TEXT_PRIVACY, EXTRACT_BUTTON];
    const places = order.map((piece) => html.indexOf(piece));
    expect(places.every((place) => place > -1)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("offers a file, a box for the text, the track, the person and the button", () => {
    const html = render();
    expect(html).toContain(TEXT_PICK_STATUS);
    expect(html).toContain(TEXT_FILE_HINT);
    expect(html).toContain("Elegir archivo");
    expect(tag(html, "input")).toMatch(/type="file"/);
    expect(tag(html, "input")).toMatch(/accept="[^"]*\.docx[^"]*\.txt[^"]*\.md/);
    expect(tag(html, "textarea")).toMatch(/aria-label="Texto de la reunión"/);
    expect(html).toContain("Track destino");
    expect(html).toContain("Solo tareas de:");
    expect(html).toMatch(/placeholder="Tu nombre, opcional"/);
    expect(html).toContain(TEXT_PRIVACY);
    expect(extractButton(html)).toContain(EXTRACT_BUTTON);
  });

  it("lists «Automático» first, then the tracks, with the remembered one chosen", () => {
    const options = (html: string) => [...html.matchAll(/<option value="([^"]*)"( selected="")?>([^<]*)</g)].map((m) => [m[1], m[3], Boolean(m[2])]);
    expect(options(render())).toEqual([
      ["", AUTO_TRACK, true],
      ["uni", "Universidad", false],
      ["ximka", "XIMKA", false],
    ]);
    expect(options(render({ trackId: "ximka" })).map((option) => option[2])).toEqual([false, false, true]);
  });

  it("keeps the button off until there is a text, and while a file is being read", () => {
    expect(extractButton(render())).toMatch(/ disabled=""/);
    expect(extractButton(render({ text: " \n " }))).toMatch(/ disabled=""/);
    expect(extractButton(render({ text: "Enviar el informe" }))).not.toMatch(/ disabled=""/);
    const reading = render({ text: "Enviar el informe", readingFile: true });
    expect(extractButton(reading)).toMatch(/ disabled=""/);
    expect(reading).toContain("Leyendo el archivo…");
  });

  it("counts the characters, and warns when only the first 25.000 will be read", () => {
    const short = render({ text: "Enviar el informe" });
    expect(short).toContain("17 / 25.000 caracteres");
    expect(short).not.toContain("Solo se analizarán");
    const long = render({ text: "a".repeat(MAX_IMPORT_CHARS + 500) });
    expect(long).toContain("25.500 / 25.000 caracteres. Solo se analizarán los primeros 25.000.");
    expect(long).toMatch(/class="text-xs text-danger">25\.500/);
    // Over the limit it can still be sent: the rest is left out.
    expect(extractButton(long)).not.toMatch(/ disabled=""/);
  });

  it("names the file it read, and explains the one it couldn't", () => {
    const html = render({ text: "Acta", fileName: "Minuta 21-12.docx" });
    expect(html).toContain("Archivo: Minuta 21-12.docx");
    expect(html).toContain("Cambiar archivo");
    expect(html).not.toContain('role="alert"');
    expect(render({ fileError: "Ese archivo pesa más de 2 MB." })).toContain('<p role="alert" class="text-xs text-danger">Ese archivo pesa más de 2 MB.</p>');
  });

  it("while it extracts, says so, holds the fields and keeps the button focusable", () => {
    const html = render({ text: "Enviar el informe", assignee: "Ximena", busy: true });
    expect(html).toContain(TEXT_READING_STATUS);
    expect(html).not.toContain(TEXT_PICK_STATUS);
    expect(tag(html, "fieldset")).toMatch(/ disabled=""/);
    expect(extractButton(html)).toContain("Extrayendo…");
    expect(extractButton(html)).toMatch(/aria-disabled="true"/);
    expect(extractButton(html)).not.toMatch(/ disabled=""/);
    expect(html).toMatch(/value="Ximena"/);
  });

  it("shows the error of the last try between the note and the button", () => {
    const html = renderToStaticMarkup(
      <TextSource
        tracks={tracks} text="Acta" fileName={null} readingFile={false} fileError={null} trackId={null} assignee="" busy={false}
        onText={() => {}} onFile={() => {}} onTrack={() => {}} onAssignee={() => {}} onExtract={() => {}}
      >
        <p role="alert">Claude no está disponible.</p>
      </TextSource>
    );
    const [privacy, error, button] = [html.indexOf("El archivo se lee en tu dispositivo"), html.indexOf("Claude no está disponible."), html.indexOf("<button")];
    expect(privacy).toBeGreaterThan(-1);
    expect(error).toBeGreaterThan(privacy);
    expect(button).toBeGreaterThan(error);
  });
});
