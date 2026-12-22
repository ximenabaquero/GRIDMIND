import { describe, expect, it } from "vitest";
import { hasUnsavedText } from "@/app/components/Modal";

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
