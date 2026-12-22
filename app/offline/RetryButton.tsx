"use client";
import { useEffect } from "react";

/** Where «Reintentar» goes. This page's own address is /offline (the service worker
 *  redirects to it), so reloading would only show this page again. */
const HOME = "/";

// replace(), so «atrás» doesn't come back to this page once the app is open.
const openApp = () => window.location.replace(HOME);

export function RetryButton() {
  // The connection coming back is the retry this page is waiting for.
  useEffect(() => {
    window.addEventListener("online", openApp);
    return () => window.removeEventListener("online", openApp);
  }, []);

  return (
    // A form, so the button also works if this page's scripts didn't load: without them
    // the browser submits it, which opens the app just the same.
    <form
      action={HOME}
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        openApp();
      }}
    >
      <button
        type="submit"
        className="min-h-11 px-6 py-2.5 rounded-lg bg-white text-black text-sm font-medium hover:bg-white/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0D0D0F]"
      >
        Reintentar
      </button>
    </form>
  );
}
