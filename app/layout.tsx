import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Silkscreen } from "next/font/google";
import "./globals.css";
import { AuthGate } from "@/app/components/AuthGate";
import { ServiceWorkerRegister } from "@/app/components/ServiceWorkerRegister";
import { Toaster } from "@/app/components/Toaster";

// Bitmap face for titles, buttons, numbers and HUD labels. Without the metric-adjusted
// fallback face: a glyph Silkscreen lacks falls through to the monospace body face (see
// `font-pixel` in globals.css), not to an adjusted Arial.
const silkscreen = Silkscreen({
  variable: "--font-silkscreen",
  weight: ["400", "700"],
  subsets: ["latin"],
  adjustFontFallback: false,
});

// Body face: task text, descriptions and dialogs.
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  fallback: ["ui-monospace", "Cascadia Mono", "Consolas", "Menlo", "monospace"],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "GridMind",
  description: "Un tablero vivo de casillas por conquistar",
  // No `manifest` here: app/manifest.ts adds its own <link rel="manifest">.
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "GridMind" },
  icons: {
    // Setting `icons` drops the link Next derives from app/icon.svg, so it is listed again
    // (app/favicon.ico is always added first).
    icon: [
      { url: "/icon.svg", type: "image/svg+xml", sizes: "any" },
      { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icons/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    // Opaque square: iOS rounds the corners itself.
    apple: [{ url: "/icons/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="dark">
      <body className={`${silkscreen.variable} ${jetbrainsMono.variable}`}>
        <AuthGate>{children}</AuthGate>
        <Toaster />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
