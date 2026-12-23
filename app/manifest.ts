import type { MetadataRoute } from "next";

// Served at /manifest.webmanifest. Next adds its <link rel="manifest"> to every page by
// itself: don't set `metadata.manifest` in app/layout.tsx as well.

/** The app's background (--bg-base in app/globals.css): the app is dark only. */
const BACKGROUND = "#000000";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GridMind",
    short_name: "GridMind",
    description: "Un tablero vivo de casillas por conquistar",
    lang: "es",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: BACKGROUND,
    theme_color: BACKGROUND,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Full bleed, with the grid inside the safe zone: Android crops it to its own shape.
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
