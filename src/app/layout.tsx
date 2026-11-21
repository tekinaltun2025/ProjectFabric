import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Proje Evrim ve Mimari Stüdyosu",
  description:
    "Fikirlerinizi iterasyonlarla büyütün; projenin görsel ve yapısal evrimini anlık izleyin.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body className="antialiased">{children}</body>
    </html>
  );
}
