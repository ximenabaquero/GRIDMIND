import { describe, expect, it } from "vitest";
import {
  MAX_ASSIGNEE_LENGTH,
  MAX_IMPORT_CHARS,
  cleanAssigneeName,
  cleanImportText,
  clipImportText,
  parseImportPayload,
} from "@/app/features/scanner/importPayload";

const tracks = [
  { id: "guitar", name: "Guitar", kind: "session-based" },
  { id: "uni", name: "Universidad", kind: "task-based" },
];
const body = { text: "Enviar el informe el jueves.", tracks, todayLocal: "2026-12-19", weekdayLocal: "sábado" };

const parsed = (changes: object = {}) => {
  const result = parseImportPayload({ ...body, ...changes });
  if (!result.ok) throw new Error(`Rejected: ${result.error}`);
  return result.payload;
};
const rejected = (payload: unknown) => {
  const result = parseImportPayload(payload);
  if (result.ok) throw new Error("Accepted");
  expect(result.status).toBe(400);
  return result.error;
};

describe("cleanImportText", () => {
  it("tidies the line breaks and the spaces, and keeps the paragraphs apart", () => {
    expect(cleanImportText("  Uno\r\nDos\rTres \t \n\n\n\n  Cuatro\u00a0cinco  ")).toBe("Uno\nDos\nTres\n\nCuatro cinco");
  });

  it("drops the control and text-direction characters", () => {
    expect(cleanImportText("a\u0000b\u0007c\u202Ed\u2066e\uFEFFf")).toBe("abcdef");
  });
});

describe("clipImportText", () => {
  it("leaves a text that fits as it is", () => {
    expect(clipImportText("hola")).toEqual({ text: "hola", clipped: false });
    const exact = "a".repeat(MAX_IMPORT_CHARS);
    expect(clipImportText(exact)).toEqual({ text: exact, clipped: false });
  });

  it("cuts a longer one to 25.000 characters and says so", () => {
    const { text, clipped } = clipImportText("a".repeat(MAX_IMPORT_CHARS + 1));
    expect(MAX_IMPORT_CHARS).toBe(25_000);
    expect(text).toHaveLength(MAX_IMPORT_CHARS);
    expect(clipped).toBe(true);
  });

  it("never cuts a character in two, nor ends in a space", () => {
    // The emoji takes two units: the limit falls between them.
    expect(clipImportText("abc😀def", 4)).toEqual({ text: "abc", clipped: true });
    expect(clipImportText("abc😀def", 5)).toEqual({ text: "abc😀", clipped: true });
    expect(clipImportText("uno dos", 4)).toEqual({ text: "uno", clipped: true });
  });
});

describe("cleanAssigneeName", () => {
  it("keeps one clean line of at most 60 characters", () => {
    expect(cleanAssigneeName("  Sara\n Ximena\t ")).toBe("Sara Ximena");
    expect(cleanAssigneeName(`${"x".repeat(MAX_ASSIGNEE_LENGTH - 1)} yz`)).toHaveLength(MAX_ASSIGNEE_LENGTH - 1);
    expect(cleanAssigneeName("a\u202Eb\u0000c")).toBe("ab c");
  });

  it("takes anything that isn't text as no name", () => {
    for (const value of [undefined, null, 7, {}, ["Ana"], true]) expect(cleanAssigneeName(value)).toBe("");
  });
});

describe("parseImportPayload", () => {
  it("accepts the minimum: a text, the tracks and today", () => {
    expect(parsed()).toEqual({
      text: "Enviar el informe el jueves.",
      tracks,
      todayLocal: "2026-12-19",
      weekdayLocal: "sábado",
      defaultTrackId: null,
      assigneeName: "",
    });
  });

  it("cleans the text and cuts it to the limit", () => {
    expect(parsed({ text: "  Uno\r\n\r\n\r\n\r\nDos  " }).text).toBe("Uno\n\nDos");
    expect(parsed({ text: "palabra ".repeat(10_000) }).text.length).toBeLessThanOrEqual(MAX_IMPORT_CHARS);
    expect(parsed({ text: "a".repeat(MAX_IMPORT_CHARS + 5_000) }).text).toHaveLength(MAX_IMPORT_CHARS);
  });

  it("rejects a request without text", () => {
    expect(rejected({ ...body, text: undefined })).toMatch(/Falta el texto/);
    expect(rejected({ ...body, text: 12 })).toMatch(/Falta el texto/);
    expect(rejected({ ...body, text: " \n\t " })).toMatch(/no tiene texto/);
    for (const payload of [null, "texto", [], 3]) expect(rejected(payload)).toMatch(/no es válida/);
  });

  it("needs a track, and keeps only the well-formed ones", () => {
    expect(rejected({ ...body, tracks: [] })).toMatch(/al menos un track/);
    expect(rejected({ ...body, tracks: "uni" })).toMatch(/al menos un track/);
    expect(parsed({ tracks: [...tracks, { id: 3, name: "x" }, { id: "uni", name: "Repetido" }] }).tracks).toEqual(tracks);
  });

  it("takes the fixed track when it is one of the tracks", () => {
    expect(parsed({ defaultTrackId: "uni" }).defaultTrackId).toBe("uni");
    for (const none of [undefined, null, ""]) expect(parsed({ defaultTrackId: none }).defaultTrackId).toBeNull();
  });

  it("rejects a fixed track that isn't among them", () => {
    expect(rejected({ ...body, defaultTrackId: "archivado" })).toMatch(/ya no está entre tus tracks activos/);
    expect(rejected({ ...body, defaultTrackId: 5 })).toMatch(/ya no está entre tus tracks activos/);
  });

  it("cleans the name of the person, and ignores one that isn't text", () => {
    expect(parsed({ assigneeName: "  Ximena \n" }).assigneeName).toBe("Ximena");
    expect(parsed({ assigneeName: 42 }).assigneeName).toBe("");
  });

  it("needs today's date with its own weekday", () => {
    expect(rejected({ ...body, weekdayLocal: "jueves" })).toMatch(/fecha de tu dispositivo/);
    expect(rejected({ ...body, todayLocal: "2026-02-31" })).toMatch(/fecha de tu dispositivo/);
    expect(rejected({ ...body, todayLocal: undefined })).toMatch(/fecha de tu dispositivo/);
  });
});
