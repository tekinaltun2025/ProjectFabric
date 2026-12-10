import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next, Atkinson_Hyperlegible_Mono } from "next/font/google";
import "./globals.css";
import AuthProvider from "@/components/auth-provider";
import DesignProvider from "@/components/design-provider";
import { bootScript } from "@/lib/design";
import { DEFAULT_DESIGN, DEFAULT_THEME, themesCss } from "@/lib/themes";

// Yazı tipi yalnız yeni tasarımda kullanılır (globals.css: [data-design="yeni"] --font-sans).
const sans = Atkinson_Hyperlegible_Next({ subsets: ["latin", "latin-ext"], variable: "--font-atkinson", display: "swap" });
const mono = Atkinson_Hyperlegible_Mono({ subsets: ["latin", "latin-ext"], variable: "--font-atkinson-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Proje Evrim ve Mimari Stüdyosu",
  description:
    "Fikirlerinizi iterasyonlarla büyütün; projenin görsel ve yapısal evrimini anlık izleyin.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Nitelikleri boyamadan önce <head> betiği günceller; bu yüzden sunucu çıktısıyla farkı bilerek susturulur.
    <html lang="tr" data-design={DEFAULT_DESIGN} data-theme={DEFAULT_THEME} className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: themesCss() }} />
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body className="antialiased">
        <DesignProvider>
          <AuthProvider>{children}</AuthProvider>
        </DesignProvider>
      </body>
    </html>
  );
}
