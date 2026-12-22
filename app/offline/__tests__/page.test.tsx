import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ServiceWorkerRegister } from "@/app/components/ServiceWorkerRegister";
import { isOpenPage, OFFLINE_PATH } from "@/app/lib/openPages";
import OfflinePage, { metadata } from "@/app/offline/page";

const html = renderToStaticMarkup(<OfflinePage />);
const textOf = (tag: string) => html.match(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`))?.[1];

describe("the offline page", () => {
  it("says there is no connection, in Spanish, without promising a sync the app doesn't do", () => {
    expect(textOf("h1")).toBe("Sin conexión");
    expect(html).toContain("Tus tareas están a salvo. Vuelve a intentarlo cuando tengas señal.");
    expect(html).not.toMatch(/sincroniz/i);
  });

  it("has one «Reintentar» button", () => {
    expect([...html.matchAll(/<button/g)]).toHaveLength(1);
    expect(textOf("button")).toBe("Reintentar");
  });

  it("opens the app even if its scripts never run: the button submits a plain form", () => {
    expect(html).toMatch(/<form[^>]*action="\/"[^>]*method="get"[^>]*>\s*<button[^>]*type="submit"/);
  });

  it("keeps the drawing out of the way of screen readers", () => {
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("stays out of search engines and names itself in the tab", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.title).toBe("Sin conexión · GridMind");
  });
});

describe("isOpenPage", () => {
  it("lets the offline page through without a session", () => {
    expect(isOpenPage(OFFLINE_PATH)).toBe(true);
    expect(isOpenPage("/offline")).toBe(true);
  });

  it("still lets the preview harness through", () => {
    expect(isOpenPage("/preview")).toBe(true);
    expect(isOpenPage("/preview/modal")).toBe(true);
  });

  it.each(["/", "/offline-mode", "/offline/x", "/app/offline", "", null, undefined])("keeps %j behind the sign-in", (path) => {
    expect(isOpenPage(path)).toBe(false);
  });
});

describe("ServiceWorkerRegister", () => {
  it("renders nothing", () => {
    expect(renderToStaticMarkup(<ServiceWorkerRegister />)).toBe("");
  });
});
