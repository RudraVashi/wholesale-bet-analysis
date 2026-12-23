import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { Shell } from "@/components/layout/shell";
import { DEFAULT_VIEW, VIEW_SCRIPT } from "@/lib/view";
import "./globals.css";

/** Every weight in one file, and its width too: titles and big numbers are set a little narrower. */
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: "Edge Desk",
  description: "Which PrizePicks picks are worth playing and which to skip, judged by what the sportsbooks charge.",
  // Added to an iPhone home screen, it opens full screen with the status bar over the page.
  appleWebApp: { capable: true, title: "Edge Desk", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#17191c",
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
      <body className={`${archivo.variable} antialiased`} style={{ "--font-body": "var(--font-archivo), ui-sans-serif, system-ui" } as React.CSSProperties}>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
