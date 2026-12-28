import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Serza Agent — Tailnet Access Control",
  description: "Manage Tailscale device access and per-device keys for Claude via the Serza MCP server.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
