import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "mynote cloud — Ruang untuk pikiran yang jernih",
  description: "Pendamping cloud opsional mynote untuk sinkronisasi desktop, pairing perangkat, dan tema.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
