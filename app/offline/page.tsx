import type { Metadata } from "next";
import { RetryButton } from "./RetryButton";

export const metadata: Metadata = {
  title: "Sin conexión · GridMind",
  robots: { index: false, follow: false },
};

/** What the service worker (public/sw.js) shows when the app is opened with no network.
 *  AuthGate lets it through without a session, see app/lib/openPages.ts. */
export default function OfflinePage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-6 px-6 text-center bg-bg-base">
      <svg
        aria-hidden="true"
        width="44"
        height="44"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-text-muted"
      >
        <path d="M5 12.5a10 10 0 0 1 4.2-2.6" />
        <path d="M14.5 9.6a10 10 0 0 1 4.5 2.9" />
        <path d="M2 9a15 15 0 0 1 4.6-3" />
        <path d="M10.4 4.6A15 15 0 0 1 22 9" />
        <path d="M8.5 16a5 5 0 0 1 7 0" />
        <path d="M12 19.5h.01" />
        <path d="M3 3l18 18" />
      </svg>
      <div className="flex flex-col items-center gap-2">
        <p className="text-xs font-medium uppercase tracking-widest text-text-muted">GridMind</p>
        <h1 className="text-2xl font-bold tracking-tight text-text-primary">Sin conexión</h1>
        <p className="max-w-xs text-sm text-text-secondary">
          Tus tareas están a salvo. Vuelve a intentarlo cuando tengas señal.
        </p>
      </div>
      <RetryButton />
    </main>
  );
}
