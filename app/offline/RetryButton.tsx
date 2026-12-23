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
        className="pixel-btn pixel-btn-primary pixel-brackets min-h-11 px-4"
      >
        Reintentar
      </button>
    </form>
  );
}
