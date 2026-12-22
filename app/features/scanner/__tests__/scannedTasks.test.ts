import { describe, expect, it } from "vitest";
import type { ScanTrack } from "@/app/features/scanner/scanPayload";
import {
  MAX_TASKS,
  MAX_TASK_TEXT_LENGTH,
  fallbackTrackId,
  readModelAnswer,
  sanitizeTasks,
} from "@/app/features/scanner/scannedTasks";

const guitar: ScanTrack = { id: "guitar", name: "Guitar", kind: "session-based" };
const gym: ScanTrack = { id: "gym", name: "Gym", kind: "task-based" };
const uni: ScanTrack = { id: "uni", name: "Universidad", kind: "task-based" };
const context = { tracks: [guitar, gym, uni], todayLocal: "2026-12-19" };
const task = { text: "Leer cap. 6", trackId: "uni", date: "2026-12-21", done: false };

describe("fallbackTrackId", () => {
  it("is the first task-based track, or the first one if there is none", () => {
    expect(fallbackTrackId([guitar, gym, uni])).toBe("gym");
    expect(fallbackTrackId([guitar])).toBe("guitar");
  });
});

describe("sanitizeTasks", () => {
  it("keeps valid tasks as they are, and only their known fields", () => {
    expect(sanitizeTasks([{ ...task, status: "done", id: "x" }], context)).toEqual([task]);
  });

  it("an unknown or missing trackId goes to the fallback", () => {
    for (const trackId of ["piano", "", undefined, 3, "__proto__"]) {
      expect(sanitizeTasks([{ ...task, trackId }], context)[0].trackId).toBe("gym");
    }
  });

  it("takes a trackId that only differs in capitals, which Claude may change", () => {
    expect(sanitizeTasks([{ ...task, trackId: "UNI" }], context)[0].trackId).toBe("uni");
    // The exact one wins when two ids differ only in that.
    const tracks = [{ ...gym, id: "aB" }, { ...uni, id: "Ab" }];
    expect(sanitizeTasks([{ ...task, trackId: "Ab" }], { ...context, tracks })[0].trackId).toBe("Ab");
  });

  it("a malformed date is today", () => {
    for (const date of ["2026-02-31", "mañana", "21/12/2026", "", null, undefined]) {
      expect(sanitizeTasks([{ ...task, date }], context)[0].date).toBe("2026-12-19");
    }
  });

  it("only a real true is done", () => {
    const done = (value: unknown) => sanitizeTasks([{ ...task, done: value }], context)[0].done;
    expect(done(true)).toBe(true);
    for (const value of ["true", 1, null, undefined]) expect(done(value)).toBe(false);
  });

  it("drops what isn't a task and tasks without text", () => {
    expect(sanitizeTasks([null, "x", 3, [], {}, { ...task, text: " \n " }, { ...task, text: 5 }], context)).toEqual([]);
    expect(sanitizeTasks([], context)).toEqual([]);
  });

  it("leaves the text in one line, without control or direction characters, and cuts it", () => {
    const textOf = (text: string) => sanitizeTasks([{ ...task, text }], context)[0].text;
    expect(textOf("  Leer\n\tcap.\u0000 6\u202E ")).toBe("Leer cap. 6");
    expect(textOf("x".repeat(5000))).toHaveLength(MAX_TASK_TEXT_LENGTH);
    expect(textOf("👨‍👩‍👧 Llamar")).toBe("👨‍👩‍👧 Llamar");
  });

  it("removes repeated tasks: same text (whatever its case), track and day", () => {
    const result = sanitizeTasks(
      [task, { ...task, text: "LEER  cap. 6" }, { ...task, date: "2026-12-22" }, { ...task, trackId: "gym" }],
      context
    );
    expect(result.map((t) => [t.trackId, t.date])).toEqual([
      ["uni", "2026-12-21"],
      ["uni", "2026-12-22"],
      ["gym", "2026-12-21"],
    ]);
  });

  it("caps the number of tasks", () => {
    const many = Array.from({ length: MAX_TASKS + 40 }, (_, i) => ({ ...task, text: `Tarea ${i}` }));
    expect(sanitizeTasks(many, context)).toHaveLength(MAX_TASKS);
  });
});

describe("readModelAnswer", () => {
  const answer = (text: string, extra: object = {}) => ({
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    ...extra,
  });

  it("returns the tasks of the JSON in the text, joining its blocks and skipping the thinking", () => {
    expect(readModelAnswer(answer('{"tasks":[1]}'))).toEqual({ kind: "tasks", tasks: [1] });
    const content = [
      { type: "thinking", thinking: '{"tasks":[9]}', signature: "sig" },
      { type: "text", text: '{"tasks":' },
      { type: "text", text: "[]}" },
    ];
    expect(readModelAnswer(answer("", { content }))).toEqual({ kind: "tasks", tasks: [] });
  });

  it("reads the JSON inside a ```json block, or between blank lines", () => {
    for (const text of ['```json\n{"tasks":[1]}\n```', '```\n{"tasks":[1]}```', '\n  {"tasks":[1]}\n']) {
      expect(readModelAnswer(answer(text)), text).toEqual({ kind: "tasks", tasks: [1] });
    }
  });

  it("tells a refused and a cut answer from a malformed one", () => {
    const refusal = { stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" } };
    expect(readModelAnswer(answer("", refusal))).toEqual({ kind: "blocked", reason: "cyber" });
    expect(readModelAnswer(answer("No puedo.", { stop_reason: "refusal" }))).toEqual({ kind: "blocked", reason: "refusal" });
    expect(readModelAnswer(answer('{"tasks":[{"te', { stop_reason: "max_tokens" }))).toEqual({ kind: "truncated" });
  });

  it("anything else is malformed", () => {
    const bodies = [
      null,
      "x",
      {},
      { content: [], stop_reason: "end_turn" },
      { content: [{}], stop_reason: "end_turn" },
      answer(""),
      answer("Claro, aquí:"),
      answer("[]"),
      answer('{"tasks":"no"}'),
      // Only "end_turn" promises the JSON that was asked for.
      answer('{"tasks":[]}', { stop_reason: "tool_use" }),
      answer('{"tasks":[]}', { stop_reason: "schema_enforcement_failed" }),
      answer('{"tasks":[]}', { stop_reason: undefined }),
    ];
    for (const body of bodies) {
      expect(readModelAnswer(body), JSON.stringify(body)).toEqual({ kind: "malformed" });
    }
  });
});
