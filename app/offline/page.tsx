import type { Metadata } from "next";
import { PixelHeart } from "@/app/components/pixel/GridMindLogo";
import { PixelIcon } from "@/app/components/pixel/PixelIcon";
import { RpgDialog } from "@/app/components/pixel/RpgDialog";
import { RetryButton } from "./RetryButton";

export const metadata: Metadata = {
  title: "Sin conexión · GridMind",
  robots: { index: false, follow: false },
};

/** What the service worker (public/sw.js) shows when the app is opened with no network.
 *  AuthGate lets it through without a session, see app/lib/openPages.ts. Everything on it
 *  is drawn in code: it asks for no data, no session and no image. */
export default function OfflinePage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-6 px-6 text-center bg-bg-base">
      {/* A crossed-out signal meter. */}
      <PixelIcon name="noSignal" scale={4} className="text-accent" />
      <div className="flex flex-col items-center gap-3">
        <p className="font-pixel flex items-center gap-2 text-base leading-5 text-accent">
          GridMind
          <PixelHeart />
        </p>
        <h1 className="font-pixel text-2xl leading-8 text-text-primary">Sin conexión</h1>
      </div>
      <RpgDialog className="w-full max-w-xs text-left">
        Tus tareas están a salvo. Vuelve a intentarlo cuando tengas señal.
      </RpgDialog>
      <RetryButton />
    </main>
  );
}
