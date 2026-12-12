import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bare — Less Between",
  description: "A lightweight, monochrome public web proxy with readable request metrics and script-free browsing controls.",
  applicationName: "Bare Proxy",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  colorScheme: "only light",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
