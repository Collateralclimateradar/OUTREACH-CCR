import type { Metadata, Viewport } from "next";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/bodoni-moda";
import "./globals.css";
import { Toaster } from "@/components/ui";

export const metadata: Metadata = {
  title: { default: "CCR Outreach", template: "%s | CCR Outreach" },
  description: "Private business development platform for CCR – Collateral Climate Radar.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#0a0a0b", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-obsidian font-sans text-platinum"><Toaster>{children}</Toaster></body>
    </html>
  );
}
