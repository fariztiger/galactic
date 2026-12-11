import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QuBit — a Solana wallet with a post-quantum witness",
  description:
    "Every spend is signed twice: Ed25519 for Solana today, Falcon-512 as a post-quantum attestation that still means something after the curve is broken.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
