import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExportOptions } from "@/app/features/export/ExportOptions";
import type { ExportKind } from "@/app/features/export/runExport";

const attr = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];

/** Each button as a screen reader announces it: its name and its description, both taken
 *  from the elements its aria-labelledby and aria-describedby point to. */
function buttons(busy: ExportKind | null) {
  const html = renderToStaticMarkup(<ExportOptions busy={busy} onExport={() => {}} />);
  const textOf = (id: string | undefined) => html.match(new RegExp(`id="${id}"[^>]*>([^<]*)<`))?.[1];
  return [...html.matchAll(/<button[^>]*>/g)].map(([tag]) => ({
    name: textOf(attr(tag, "aria-labelledby")),
    description: textOf(attr(tag, "aria-describedby")),
    ariaDisabled: attr(tag, "aria-disabled"),
    disabled: / disabled(=|>| )/.test(tag),
  }));
}

describe("ExportOptions", () => {
  it("offers the two files, each named by what it does", () => {
    const [json, csv] = buttons(null);
    expect(json.name).toBe("Exportar JSON completo");
    expect(json.description).toMatch(/tracks.*tareas, sesiones, métricas y notas.*jefes/);
    expect(csv.name).toBe("Exportar CSV de actividad");
    expect(csv.description).toMatch(/Una fila por cada día con actividad/);
    expect(buttons(null).map((b) => b.ariaDisabled)).toEqual(["false", "false"]);
  });

  it.each(["json", "csv"] as const)("while the %s export runs, says so and takes no other click", (kind) => {
    const state = buttons(kind);
    const running = kind === "json" ? 0 : 1;
    expect(state[running].name).toBe("Exportando…");
    expect(state[1 - running].name).toBe(kind === "json" ? "Exportar CSV de actividad" : "Exportar JSON completo");
    expect(state.map((b) => b.ariaDisabled)).toEqual(["true", "true"]);
    // aria-disabled, not disabled: the focused button keeps the focus inside the modal.
    expect(state.map((b) => b.disabled)).toEqual([false, false]);
  });
});
