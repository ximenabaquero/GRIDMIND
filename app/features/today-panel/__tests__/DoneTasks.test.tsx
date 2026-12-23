import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DoneTasks, MAX_DONE_LINES, doneLabel } from "@/app/features/today-panel/DoneTasks";

const render = (count: number, open = false) =>
  renderToStaticMarkup(
    <DoneTasks count={count} defaultOpen={open}>
      {Array.from({ length: count }, (_, i) => (
        <li key={i}>Tarea {i + 1}</li>
      ))}
    </DoneTasks>
  );
const lines = (html: string) => html.match(/data-done-line/g)?.length ?? 0;
const attr = (html: string, tag: string, name: string) =>
  html.match(new RegExp(`<${tag}[^>]*>`))?.[0].match(new RegExp(` ${name}="([^"]*)"`))?.[1];

describe("doneLabel", () => {
  it("counts in Spanish, one or many", () => {
    expect(doneLabel(1)).toBe("1 hecha");
    expect(doneLabel(4)).toBe("4 hechas");
  });
});

describe("DoneTasks", () => {
  it("draws nothing while no task is done", () => {
    expect(render(0)).toBe("");
  });

  it("draws a line for each task that is done, and says how many", () => {
    const html = render(3);
    expect(lines(html)).toBe(3);
    expect(html).toContain("3 hechas");
  });

  it("stops drawing lines at the most it shows, but keeps counting", () => {
    const html = render(MAX_DONE_LINES + 5);
    expect(lines(html)).toBe(MAX_DONE_LINES);
    expect(html).toContain(`${MAX_DONE_LINES + 5} hechas`);
  });

  it("keeps the done tasks folded until the lines are pressed", () => {
    const html = render(2);
    expect(attr(html, "button", "aria-expanded")).toBe("false");
    expect(attr(html, "ul", "class")).toBe("hidden");
    // The lines are the button that shows them, and it says what it is.
    expect(attr(html, "button", "aria-label")).toBe("2 hechas hoy");
    expect(attr(render(1), "button", "aria-label")).toBe("1 hecha hoy");
    expect(attr(html, "button", "aria-controls")).toBe(attr(html, "ul", "id"));
  });

  it("shows them as a list once open", () => {
    const html = render(2, true);
    expect(attr(html, "button", "aria-expanded")).toBe("true");
    expect(attr(html, "ul", "class")).not.toContain("hidden");
    expect(html).toContain("<li>Tarea 2</li>");
  });
});
