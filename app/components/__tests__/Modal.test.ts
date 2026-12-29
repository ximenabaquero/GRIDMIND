import { describe, expect, it } from "vitest";
import { claimKey, hasUnsavedText, isTopModal } from "@/app/components/Modal";

// The rule behind Escape: with unsaved text the first press only leaves the field.
describe("hasUnsavedText", () => {
  it("is true for text typed in an empty field", () => {
    expect(hasUnsavedText({ type: "text", value: "Leer cap. 6" }, "")).toBe(true);
    expect(hasUnsavedText({ type: "textarea", value: "Costó el puente" }, "")).toBe(true);
    expect(hasUnsavedText({ type: "number", value: "92" }, "")).toBe(true);
  });

  it("is true for a field whose value was changed", () => {
    expect(hasUnsavedText({ type: "text", value: "Gym 2" }, "Gym")).toBe(true);
  });

  it("is false when there is nothing to lose", () => {
    expect(hasUnsavedText({ type: "text", value: "" }, "")).toBe(false);
    expect(hasUnsavedText({ type: "text", value: "   " }, "")).toBe(false);
    expect(hasUnsavedText({ type: "text", value: "Gym" }, "Gym")).toBe(false);
  });

  it("is false for what isn't a text field", () => {
    expect(hasUnsavedText({ type: "range", value: "5" }, "3")).toBe(false);
    expect(hasUnsavedText({ type: "checkbox", value: "on" })).toBe(false);
    expect(hasUnsavedText({})).toBe(false);
  });
});

// One modal over another ("Empezar con IA" over the window of a track): Escape and Tab are
// for the one on top alone.
describe("isTopModal", () => {
  const plain = (id: string) => ({ id, above: false });
  const over = (id: string) => ({ id, above: true });

  it("the only one open has the keys", () => {
    expect(isTopModal("a", [plain("a")])).toBe(true);
    expect(isTopModal("ai", [over("ai")])).toBe(true);
  });

  it("with one over another, only the newest has them", () => {
    expect(isTopModal("b", [plain("a"), plain("b")])).toBe(true);
    expect(isTopModal("a", [plain("a"), plain("b")])).toBe(false);
    expect(isTopModal("ai", [plain("day"), over("ai")])).toBe(true);
    expect(isTopModal("day", [plain("day"), over("ai")])).toBe(false);
  });

  // The result of the weekly fight opens by itself: with "Empezar con IA" open, it is
  // drawn behind it, and the keys stay with the window in sight.
  it("one that opens later under the one drawn above doesn't take them", () => {
    expect(isTopModal("ai", [over("ai"), plain("boss")])).toBe(true);
    expect(isTopModal("boss", [over("ai"), plain("boss")])).toBe(false);
    expect(isTopModal("ai", [plain("day"), over("ai"), plain("boss")])).toBe(true);
  });

  it("once the one above closes, the newest of the rest has them", () => {
    expect(isTopModal("boss", [plain("day"), plain("boss")])).toBe(true);
  });

  it("none has them when none is open", () => {
    expect(isTopModal("a", [])).toBe(false);
  });
});

// Every modal hears every key: the one that answers a press takes it, so the one under it
// (on top by the time its own listener runs) doesn't close with the same Escape.
describe("claimKey", () => {
  it("a press is for the first modal that takes it", () => {
    const answered = new WeakSet<object>();
    const escape = { key: "Escape" };
    expect(claimKey(escape, answered)).toBe(true);
    expect(claimKey(escape, answered)).toBe(false);
  });

  it("the next press is another one", () => {
    const answered = new WeakSet<object>();
    expect(claimKey({ key: "Escape" }, answered)).toBe(true);
    expect(claimKey({ key: "Escape" }, answered)).toBe(true);
  });
});
