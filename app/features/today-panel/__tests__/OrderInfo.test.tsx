import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ORDER_PRIVACY, OrderInfo } from "../OrderInfo";

const markup = (current: boolean) => renderToStaticMarkup(<OrderInfo textId="privacy" current={current} />);

describe("OrderInfo", () => {
  it("says, word for word, what is sent to Claude", () => {
    expect(ORDER_PRIVACY).toBe(
      "Envía a Claude (Anthropic) el texto de tus tareas sin marcar y el nombre de su track."
    );
    expect(markup(true)).toContain(`>${ORDER_PRIVACY}</p>`);
  });

  it("is a button with a name that starts closed and points at its note", () => {
    const html = markup(true);
    const button = /<button[^>]*>/.exec(html)?.[0] ?? "";
    expect(button).toContain('type="button"');
    expect(button).toContain('aria-label="Qué se envía a Claude"');
    expect(button).toContain('aria-expanded="false"');
    const noteId = /aria-controls="([^"]+)"/.exec(button)?.[1];
    expect(noteId).toBeTruthy();
    // The note is in the page, hidden, with the sentence under the id the order button uses.
    expect(html).toMatch(new RegExp(`<div id="${noteId}" role="note" hidden=""[^>]*><p id="privacy"`));
  });

  it("marks the sentence as the panel's hint only when the next press sends something", () => {
    expect(markup(true)).toContain('data-order-hint="ask"');
    expect(markup(false)).not.toContain("data-order-hint");
    expect(markup(false)).toContain(ORDER_PRIVACY);
  });
});
