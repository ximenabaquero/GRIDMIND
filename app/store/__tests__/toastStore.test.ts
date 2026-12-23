import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, useToastStore } from "@/app/store/toastStore";

const shown = () => useToastStore.getState().toasts;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  useToastStore.setState({ toasts: [] });
});
afterEach(() => {
  for (const { id } of shown()) toast.dismiss(id);
  vi.useRealTimers();
});

describe("a toast with something to do about it", () => {
  it("carries its button, and stays as long as it was asked to", () => {
    const run = vi.fn();
    toast.success("Borraste «Resumen».", { duration: 8000, action: { label: "Deshacer", run } });
    expect(shown()).toHaveLength(1);
    expect(shown()[0].action?.label).toBe("Deshacer");
    vi.advanceTimersByTime(7999);
    expect(shown()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(shown()).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("a toast without one has none", () => {
    toast.success("Exportación lista");
    toast.error("No se pudo guardar");
    expect(shown().map((t) => t.action)).toEqual([undefined, undefined]);
  });

  it("the same message raised again undoes the newest: its button is the new one", () => {
    const first = vi.fn();
    const second = vi.fn();
    toast.success("Borraste «Leer».", { action: { label: "Deshacer", run: first } });
    toast.success("Borraste «Leer».", { action: { label: "Deshacer", run: second } });
    expect(shown()).toHaveLength(1);
    shown()[0].action!.run();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("the same message raised again without a button keeps the one it had", () => {
    const run = vi.fn();
    toast.success("Borraste «Leer».", { action: { label: "Deshacer", run } });
    toast.success("Borraste «Leer».");
    expect(shown()[0].action?.label).toBe("Deshacer");
  });

  it("an error grouped into another one doesn't bring its button with it", () => {
    toast.error("No se pudo guardar");
    toast.error("No se pudo mover", { action: { label: "Reintentar", run: () => {} } });
    expect(shown()).toHaveLength(1);
    expect(shown()[0].grouped).toEqual(["No se pudo mover"]);
    expect(shown()[0].action).toBeUndefined();
  });

  it("two different deletions each keep their own", () => {
    toast.success("Borraste «a».", { action: { label: "Deshacer", run: () => {} } });
    toast.success("Borraste «b».", { action: { label: "Deshacer", run: () => {} } });
    expect(shown().map((t) => t.message)).toEqual(["Borraste «a».", "Borraste «b»."]);
    expect(shown().every((t) => t.action?.label === "Deshacer")).toBe(true);
  });
});
