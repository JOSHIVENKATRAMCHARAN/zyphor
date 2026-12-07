import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zyphor | E2E Encrypted Transfers",
  description: "Securely share files with end-to-end encryption. No size limits, completely private.",
};

import { Providers } from "./providers";
import CookieConsentGate from "@/components/CookieConsentGate";
import WebAnalytics from "@/components/WebAnalytics";
import { SpeedInsights } from "@vercel/speed-insights/next";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <Providers>
          {children}
          <CookieConsentGate />
          <WebAnalytics />
          <SpeedInsights />
        </Providers>
      </body>
    </html>
  );
}
