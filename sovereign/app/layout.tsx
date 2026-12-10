import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sovereign — One key. Four apps. Your Solana workflow, sovereign.",
  description:
    "Sovereign is a four-app Solana suite: Predict for discovery and execution, Shield for privacy-pool settlement, Signal for market data, Guild for academy, governance and staking. Non-custodial by construction.",
  applicationName: "Sovereign",
  keywords: [
    "Solana",
    "prediction markets",
    "pm-AMM",
    "privacy pools",
    "market data",
    "non-custodial",
    "post-quantum",
  ],
  openGraph: {
    title: "Sovereign — One key. Four apps.",
    description:
      "Discovery, execution, compliance and custody in one non-custodial Solana suite.",
    type: "website",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#07080A",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        {/* Skyline: a single hairline that grounds the fixed nav. */}
        <div aria-hidden className="fixed inset-x-0 top-0 z-40 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
        <div className="relative z-10">{children}</div>
      </body>
    </html>
  );
}
