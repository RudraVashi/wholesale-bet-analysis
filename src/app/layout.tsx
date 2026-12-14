import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { Shell } from "@/components/layout/shell";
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
  description:
    "Personal +EV desk: PrizePicks lines priced against de-vigged sportsbook and exchange markets, entry EV, Kelly sizing and a CLV ledger.",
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
    <html lang="en">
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
