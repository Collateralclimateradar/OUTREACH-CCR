import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "CCR Outreach", description: "Private business development platform for CCR — Collateral Climate Radar." };
export const viewport: Viewport = { themeColor: "#0a0a0b" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body className="min-h-screen bg-obsidian text-platinum">{children}</body></html>);
}
