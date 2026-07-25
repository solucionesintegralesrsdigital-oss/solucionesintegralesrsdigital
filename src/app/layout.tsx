import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DocFlow Móvil — Gestión Documental",
  description:
    "Aplicación móvil para gestionar empresas, actividades y plantillas de documentos con guardado automático en Google Drive.",
  keywords: [
    "DocFlow",
    "documentos",
    "Google Drive",
    "gestión documental",
    "móvil",
  ],
  authors: [{ name: "Soluciones" }],
  icons: {
    icon: "/logo.png",
  },
  manifest: undefined,
  openGraph: {
    title: "DocFlow Móvil",
    description: "Gestión documental móvil con Google Drive",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#105090",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster position="top-center" richColors />
      </body>
    </html>
  );
}
