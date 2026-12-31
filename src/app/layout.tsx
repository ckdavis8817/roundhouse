import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { brand } from "@/config/brand";

export const metadata: Metadata = { title: brand.name, description: brand.description, robots: { index: false, follow: false }, appleWebApp: { capable: true, title: brand.name, statusBarStyle: "black" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0F1F1A" };

export default async function Root({ children }: { children: React.ReactNode }) {
  await connection(); // Render per request, so each page gets its own script nonce.
  return <html lang="en"><body>{children}</body></html>;
}
