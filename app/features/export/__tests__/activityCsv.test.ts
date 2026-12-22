import { describe, expect, it } from "vitest";
import {
  ACTIVITY_COLUMNS,
  CSV_BOM,
  activityFileName,
  buildActivityCsv,
  buildActivityRows,
  escapeCsvField,
  hasActivity,
  neutralizeFormula,
  summarizeItems,
  toCsv,
} from "@/app/features/export/activityCsv";
import { toExportData } from "@/app/features/export/exportData";
import { GUITAR_NOTE, rows } from "./fixtures";

/** Reads a CSV back as RFC 4180 says, to check that what was written survives the trip. */
function parseCsv(text: string): string[][] {
  const table: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') {
        field += char;
      } else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" && text[i + 1] === "\n") {
      table.push([...row, field]);
      row = [];
      field = "";
      i++;
    } else {
      field += char;
    }
  }
  return table;
}

describe("escapeCsvField", () => {
  it("leaves plain text as it is, accents included", () => {
    expect(escapeCsvField("Universidad")).toBe("Universidad");
    expect(escapeCsvField("Inglés: lección 3; repaso")).toBe("Inglés: lección 3; repaso");
    expect(escapeCsvField("")).toBe("");
  });

  it("puts a field with a comma between quotes", () => {
    expect(escapeCsvField("Leer, resumir")).toBe('"Leer, resumir"');
  });

  it("doubles the quotes of a field, and quotes it", () => {
    expect(escapeCsvField('Tema "difícil"')).toBe('"Tema ""difícil"""');
    expect(escapeCsvField('"')).toBe('""""');
  });

  it("keeps a line break inside one quoted field", () => {
    expect(escapeCsvField("línea 1\nlínea 2")).toBe('"línea 1\nlínea 2"');
    expect(escapeCsvField("línea 1\r\nlínea 2")).toBe('"línea 1\r\nlínea 2"');
    expect(escapeCsvField("retorno\rsolo")).toBe('"retorno\rsolo"');
  });

  it("writes numbers bare and leaves out what isn't a value", () => {
    expect(escapeCsvField(92)).toBe("92");
    expect(escapeCsvField(0)).toBe("0");
    expect(escapeCsvField(-3.5)).toBe("-3.5");
    expect(escapeCsvField(null)).toBe("");
    expect(escapeCsvField(Number.NaN)).toBe("");
    expect(escapeCsvField(Number.POSITIVE_INFINITY)).toBe("");
  });
});

describe("neutralizeFormula", () => {
  it.each(["=SUM(A1:A9)", "+57 300 123 4567", "-2 kg", "@usuario", "\tcon tabulador", "\rcon retorno", "\ncon salto"])(
    "marks %j as text with an apostrophe",
    (text) => {
      expect(neutralizeFormula(text)).toBe(`'${text}`);
    }
  );

  it("only looks at the first character", () => {
    for (const text of ["2+2=4", "a@b.co", "cap. 6 - resumen", " =SUM(A1)", "'=ya marcado", ""]) {
      expect(neutralizeFormula(text)).toBe(text);
    }
  });

  it("is applied before the quoting, so a formula with commas stays one harmless field", () => {
    expect(escapeCsvField('=HYPERLINK("http://example.test","clic")')).toBe(
      '"\'=HYPERLINK(""http://example.test"",""clic"")"'
    );
    expect(escapeCsvField("@SUM(1,2)")).toBe('"\'@SUM(1,2)"');
    // A number is never a formula: it keeps its sign.
    expect(escapeCsvField(-5)).toBe("-5");
  });
});

describe("toCsv", () => {
  const csv = toCsv([
    ["Fecha", "Nota"],
    ["2026-12-14", "Mañana, más"],
  ]);

  it("starts with the UTF-8 byte order mark, once", () => {
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv.indexOf(CSV_BOM, 1)).toBe(-1);
    // As the bytes of the downloaded file: EF BB BF, then the header.
    const bytes = new TextEncoder().encode(csv);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes.slice(3, 8))).toBe("Fecha");
  });

  it("ends every row, the last one too, with CRLF", () => {
    expect(csv).toBe(`${CSV_BOM}Fecha,Nota\r\n2026-12-14,"Mañana, más"\r\n`);
    expect(csv.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("gives back every field when it is read as RFC 4180", () => {
    const table = [
      ["a,b", 'dijo "hola"', "dos\nlíneas", "cr\r\nlf", "", "ñandú ✓ 🎸"],
      ['","', '""', ",", "fin\n", " espacios ", "fin"],
    ];
    expect(parseCsv(toCsv(table).slice(CSV_BOM.length))).toEqual(table);
  });
});

describe("summarizeItems", () => {
  it("counts the done ones and lists every task with its mark", () => {
    expect(
      summarizeItems([
        { id: "1", text: "Leer cap. 6", done: true },
        { id: "2", text: "Taller", done: false },
        { id: "3", text: "Quiz", done: true },
      ])
    ).toBe("2/3: [x] Leer cap. 6; [ ] Taller; [x] Quiz");
  });

  it("is empty without tasks, and keeps a task on one line", () => {
    expect(summarizeItems(null)).toBe("");
    expect(summarizeItems([])).toBe("");
    expect(summarizeItems([{ id: "1", text: "  Leer\n  cap. 6 ", done: false }])).toBe("0/1: [ ] Leer cap. 6");
  });
});

describe("the activity sheet", () => {
  const data = toExportData(rows);

  it("has one row per day with activity: by day, then in the tracks' order", () => {
    expect(buildActivityRows(data)).toEqual([
      ["2026-12-14", "Guitarra", "Completado", 30, 92, GUITAR_NOTE, ""],
      ["2026-12-14", "Universidad", "En progreso", null, null, "", '1/2: [x] Leer cap. 6; [ ] Taller "integrales", parte 2'],
      ["2026-12-16", "Guitarra", "No completado", null, null, "=SUM(A1:A9)", ""],
      ["2026-12-19", "Universidad", "Completado", null, null, "", ""],
      // An archived track, in the week that crosses into 2027.
      ["2027-01-01", "Piano", "Completado", 1, null, "", ""],
    ]);
  });

  it("leaves out the empty and ghost cells that have nothing saved", () => {
    const listed = (status: string, extra: object = {}) =>
      hasActivity(toExportData({ tracks: [], bossResults: [], cells: [{ id: "c", status, ...extra }] }).cells[0]);
    expect(listed("empty")).toBe(false);
    expect(listed("ghost")).toBe(false);
    expect(listed("empty", { items: [] })).toBe(false);
    expect(listed("ghost", { reflection: { notes: "   " } })).toBe(false);
    // With something saved they are listed, whatever their status.
    expect(listed("empty", { items: [{ id: "1", text: "Leer", done: false }] })).toBe(true);
    expect(listed("empty", { session: { duration: 600, startedAt: 1 } })).toBe(true);
    expect(listed("ghost", { reflection: { metric: 0 } })).toBe(true);
    expect(listed("empty", { reflection: { feeling: "solid" } })).toBe(true);
    expect(listed("done")).toBe(true);
    expect(listed("in-progress")).toBe(true);
  });

  it("names a cell whose track wasn't read by the track's id", () => {
    const orphan = toExportData({ tracks: [], bossResults: [], cells: [rows.cells[1]] });
    expect(buildActivityRows(orphan)).toEqual([["2026-12-19", "uni", "Completado", null, null, "", ""]]);
  });

  it("is written as a CSV with its header, escaped and safe for a spreadsheet", () => {
    const csv = buildActivityCsv(data);
    expect(csv.startsWith(`${CSV_BOM}Fecha,Track,Estado,Minutos,Métrica,Nota,Resumen de tareas\r\n`)).toBe(true);
    const lines = csv.slice(CSV_BOM.length).split("\r\n");
    // The note has a comma, quotes and a line break: one quoted field, on two lines of text.
    expect(lines[1]).toBe('2026-12-14,Guitarra,Completado,30,92,"Escalas, arpegios y ""Asturias""\nMañana: +5 BPM",');
    expect(lines[2]).toBe('2026-12-14,Universidad,En progreso,,,,"1/2: [x] Leer cap. 6; [ ] Taller ""integrales"", parte 2"');
    expect(lines[3]).toBe("2026-12-16,Guitarra,No completado,,,'=SUM(A1:A9),");
    expect(lines.at(-1)).toBe("");

    const table = parseCsv(csv.slice(CSV_BOM.length));
    expect(table).toHaveLength(6);
    expect(table[0]).toEqual(ACTIVITY_COLUMNS);
    expect(table.every((row) => row.length === ACTIVITY_COLUMNS.length)).toBe(true);
    expect(table[1][5]).toBe(GUITAR_NOTE);
  });

  it("with no activity is just the header", () => {
    expect(buildActivityCsv({ tracks: [], cells: [] })).toBe(`${CSV_BOM}Fecha,Track,Estado,Minutos,Métrica,Nota,Resumen de tareas\r\n`);
  });
});

describe("activityFileName", () => {
  it("carries the date it is given", () => {
    expect(activityFileName("2026-12-19")).toBe("gridmind-actividad-2026-12-19.csv");
  });
});
