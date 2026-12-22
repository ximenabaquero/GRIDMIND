import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Silkscreen } from "next/font/google";
import "./globals.css";
import { AuthGate } from "@/app/components/AuthGate";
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
  manifest: "/manifest.json",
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
      </body>
    </html>
  );
}
