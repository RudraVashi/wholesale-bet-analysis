import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { Shell } from "@/components/layout/shell";
import { DEFAULT_VIEW, VIEW_SCRIPT } from "@/lib/view";
import "./globals.css";

const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Edge Desk",
  description: "Which PrizePicks picks are worth playing and which to skip, judged by what the sportsbooks charge.",
  // Added to an iPhone home screen, it opens full screen with the status bar over the dark header.
  appleWebApp: { capable: true, title: "Edge Desk", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0b0b0c",
  colorScheme: "dark",
  // Draw under the notch and home bar; the shell pads for them with safe-area insets.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The script changes data-view before React arrives, so the two may differ here.
    <html lang="en" data-view={DEFAULT_VIEW} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: VIEW_SCRIPT }} />
      </head>
      <body
        className={`${plexSans.variable} ${plexMono.variable} antialiased`}
        style={
          {
            "--font-body": "var(--font-plex-sans), ui-sans-serif, system-ui",
            "--font-display": "var(--font-plex-mono), ui-monospace, monospace",
          } as React.CSSProperties
        }
      >
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
