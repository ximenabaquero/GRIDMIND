import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuthGate } from "@/app/components/AuthGate";
import { ServiceWorkerRegister } from "@/app/components/ServiceWorkerRegister";
import { Toaster } from "@/app/components/Toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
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
  themeColor: "#0D0D0F",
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
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        <AuthGate>{children}</AuthGate>
        <Toaster />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
