import { describe, expect, it } from "vitest";
import { readOrderAnswer, sanitizeOrder } from "@/app/features/today-panel/orderDay/orderAnswer";
import {
  MAX_ORDER_ID_LENGTH,
  MAX_ORDER_TASKS,
  MAX_TRACK_NAME_LENGTH,
  cleanLine,
  parseOrderPayload,
} from "@/app/features/today-panel/orderDay/orderPayload";
import type { OrderTask } from "@/app/features/today-panel/orderDay/orderPayload";
import { ORDER_MAX_TOKENS, buildOrderRequest } from "@/app/features/today-panel/orderDay/orderPrompt";

const tasks: OrderTask[] = [
  { id: "a", text: "Entregar el taller", track: "Universidad", overdue: false },
  { id: "b", text: "Rutina de pierna", track: "Gym", overdue: true },
  { id: "c", text: "Practicar escalas", track: "Guitarra", overdue: false },
];
const answer = (text: string, stop_reason = "end_turn") => ({ content: [{ type: "text", text }], stop_reason });

describe("parseOrderPayload", () => {
  it("keeps valid tasks as they are, and only their four fields", () => {
    const result = parseOrderPayload({ tasks: tasks.map((task) => ({ ...task, note: "x" })), user: "u" });
    expect(result).toEqual({ ok: true, tasks });
  });

  it("cleans the texts and cuts a long track name, but never changes an id", () => {
    const id = `  ${"k".repeat(MAX_ORDER_ID_LENGTH - 4)}  `;
    const result = parseOrderPayload({
      tasks: [
        { id, text: "  Leer\tcap. 6\n", track: `U${"n".repeat(100)}`, overdue: true },
        { id: "b", text: "Rutina", track: "", overdue: false },
      ],
    });
    expect(result).toEqual({
      ok: true,
      tasks: [
        { id, text: "Leer cap. 6", track: `U${"n".repeat(MAX_TRACK_NAME_LENGTH - 1)}`, overdue: true },
        { id: "b", text: "Rutina", track: "", overdue: false },
      ],
    });
  });

  it("leaves out the tasks without text, and needs two to remain", () => {
    const blank = { id: "z", text: " \u202E ", track: "Gym", overdue: false };
    expect(parseOrderPayload({ tasks: [...tasks, blank] })).toEqual({ ok: true, tasks });
    expect(parseOrderPayload({ tasks: [tasks[0], blank] })).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects more tasks than the limit before looking at them", () => {
    const many = Array.from({ length: MAX_ORDER_TASKS + 1 }, () => null);
    expect(parseOrderPayload({ tasks: many })).toMatchObject({ ok: false, status: 400, error: /Solo se pueden ordenar/ });
  });
});

describe("cleanLine", () => {
  it("is one line of at most the given characters, without cutting an emoji in half", () => {
    expect(cleanLine(" a\r\nb\u0000c ", 10)).toBe("a b c");
    expect(cleanLine("🏋️‍♀️🏋️‍♀️🏋️‍♀️", 2)).toBe("🏋️‍♀️🏋️‍♀️");
  });
});

describe("buildOrderRequest", () => {
  it("numbers the tasks from 1 and marks the late ones", () => {
    const request = buildOrderRequest([...tasks, { id: "d", text: "Sin track", track: "", overdue: true }], "some-model");
    expect(request.model).toBe("some-model");
    expect(request.max_tokens).toBe(ORDER_MAX_TOKENS);
    expect(request.messages[0].content.split("\n").slice(1)).toEqual([
      "1. [Universidad] Entregar el taller",
      "2. [Gym] (atrasada) Rutina de pierna",
      "3. [Guitarra] Practicar escalas",
      "4. [Sin track] (atrasada) Sin track",
    ]);
    expect(request.output_config.format.schema.properties.ordered.items.properties.id.enum).toEqual(["1", "2", "3", "4"]);
  });

  it("asks for short reasons in Spanish", () => {
    expect(buildOrderRequest(tasks, "m").system).toMatch(/10 palabras como mucho/);
  });
});

describe("readOrderAnswer", () => {
  it("turns the numbers of the prompt back into the tasks' ids", () => {
    const body = answer('{"ordered":[{"id":"2","reason":"Atrasada."},{"id":"3","reason":"Corta."}],"tip":"Empieza ya."}');
    expect(readOrderAnswer(body, tasks)).toEqual({
      kind: "order",
      cut: false,
      result: { ordered: [{ id: "b", reason: "Atrasada." }, { id: "c", reason: "Corta." }], tip: "Empieza ya." },
    });
  });

  it("doesn't take a task's own id for its number", () => {
    const numbered: OrderTask[] = [{ ...tasks[0], id: "2" }, { ...tasks[1], id: "1" }];
    const result = readOrderAnswer(answer('{"ordered":[{"id":"1","reason":"x"}]}'), numbered);
    expect(result).toMatchObject({ kind: "order", result: { ordered: [{ id: "2", reason: "x" }] } });
  });

  it("uses a whole answer even if the limit was reached right at its end", () => {
    const body = answer('{"ordered":[{"id":"1","reason":"x"}],"tip":"Ya."}', "max_tokens");
    expect(readOrderAnswer(body, tasks)).toEqual({
      kind: "order",
      cut: true,
      result: { ordered: [{ id: "a", reason: "x" }], tip: "Ya." },
    });
  });

  it("recovers the whole entries of a cut answer, wherever it was cut", () => {
    const whole = '{"ordered":[{"id":"1","reason":"Uno }]} raro."},{"id":"2","reason":"Dos."}],"tip":"Un consejo."}';
    for (let length = 1; length < whole.length; length++) {
      const result = readOrderAnswer(answer(whole.slice(0, length), "max_tokens"), tasks);
      const entries = length >= whole.indexOf("],") ? 2 : length > whole.indexOf('},{"id":"2"') ? 1 : 0;
      if (entries === 0) expect(result).toEqual({ kind: "truncated" });
      else {
        expect(result).toMatchObject({ kind: "order", cut: true });
        if (result.kind !== "order") continue;
        expect(result.result.ordered.map((entry) => entry.id)).toEqual(["a", "b"].slice(0, entries));
        expect(result.result.ordered[0].reason).toBe("Uno }]} raro.");
        expect(result.result.tip).toBeUndefined();
      }
    }
  });

  it("tells a refusal, a cut and a malformed answer apart", () => {
    expect(readOrderAnswer({ stop_reason: "refusal" }, tasks)).toEqual({ kind: "blocked", reason: "refusal" });
    expect(readOrderAnswer({ stop_reason: "refusal", stop_details: { category: "bio" } }, tasks)).toEqual({
      kind: "blocked",
      reason: "bio",
    });
    expect(readOrderAnswer(answer("", "max_tokens"), tasks)).toEqual({ kind: "truncated" });
    expect(readOrderAnswer(answer("no es JSON"), tasks)).toEqual({ kind: "malformed" });
    expect(readOrderAnswer(answer('{"ordered":[{"id":"1","reason":"x"}]}', "pause_turn"), tasks)).toEqual({ kind: "malformed" });
    expect(readOrderAnswer("text", tasks)).toEqual({ kind: "malformed" });
  });
});

describe("sanitizeOrder", () => {
  const known = (id: string) => (["a", "b"].includes(id) ? id : undefined);

  it("is null without a single known task", () => {
    expect(sanitizeOrder(null, known)).toBeNull();
    expect(sanitizeOrder({ ordered: {} }, known)).toBeNull();
    expect(sanitizeOrder({ ordered: [{ id: "z", reason: "x" }, { reason: "sin id" }] }, known)).toBeNull();
  });

  it("keeps the first of a repeated task and leaves the tip out when it is empty", () => {
    const order = { ordered: [{ id: "b", reason: "1" }, { id: "b", reason: "2" }, { id: "a" }], tip: "\n" };
    expect(sanitizeOrder(order, known)).toEqual({ ordered: [{ id: "b", reason: "1" }, { id: "a", reason: "" }] });
  });
});
