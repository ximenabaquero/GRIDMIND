"use client";
import { useEffect } from "react";
import { setUpServiceWorker } from "@/app/lib/serviceWorker";

/** Registers the service worker once the app is on screen (production builds only, see
 *  app/lib/serviceWorker.ts). Renders nothing and reports nothing to the user. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    void setUpServiceWorker();
  }, []);
  return null;
}
