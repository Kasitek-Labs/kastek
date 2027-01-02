import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { widgetScriptUrl } from "@/lib/site-config";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kasitek Labs | Product company & technology studio",
  description:
    "Kasitek Labs builds Nexus, Ripple, Vessel and Spectra for agent operations, business growth, agency delivery and agent evaluation.",
  applicationName: "Kasitek Labs",
  openGraph: {
    title: "Kasitek Labs",
    description:
      "AI products for agent operations, business growth, agency delivery and agent evaluation.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#10110f",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics />
        {widgetScriptUrl ? <script async src={widgetScriptUrl} /> : null}
      </body>
    </html>
  );
}
