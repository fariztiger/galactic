import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QuBit — a Solana wallet with a post-quantum witness",
  description:
    "Every spend is signed twice: Ed25519 for Solana today, Falcon-512 as a post-quantum attestation that still means something after the curve is broken.",
};

/**
 * Watchdog, inlined so it runs even if every bundle 404s.
 *
 * A client component that fails to mount leaves an empty dark <body> that looks
 * identical to a dead deployment, and gives whoever is looking at it nothing to
 * report. If the app has not marked the body as booted within nine seconds, say
 * so on screen, in words that point at the console.
 */
const WATCHDOG = `(function(){setTimeout(function(){var b=document.body;if(!b||b.dataset.booted==="1")return;var d=document.createElement("div");d.setAttribute("data-boot-failure","1");d.style.cssText="position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483647;background:#20131a;border:1px solid #6d2b3d;color:#ffb9c6;padding:14px 16px;border-radius:9px;font:12px/1.75 ui-sans-serif,system-ui,-apple-system,sans-serif;box-shadow:0 10px 30px #0009";d.innerHTML="<strong style='color:#ffd3da'>The app never started.</strong> Its JavaScript did not run, so everything above is only the server-rendered placeholder. Open DevTools (F12) \\u2192 Console and read the first red line \\u2014 that is the real error.";b.appendChild(d);},9000);})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <noscript>
          <div
            style={{
              position: "fixed",
              left: 16,
              right: 16,
              bottom: 16,
              background: "#20131a",
              border: "1px solid #6d2b3d",
              color: "#ffb9c6",
              padding: "14px 16px",
              borderRadius: 9,
              font: "12px/1.75 ui-sans-serif, system-ui, sans-serif",
            }}
          >
            QuBit signs with Falcon-512 using the Web Crypto–backed JavaScript bundle in this page. It needs
            JavaScript enabled — there is no server-side fallback for signing.
          </div>
        </noscript>
        <script dangerouslySetInnerHTML={{ __html: WATCHDOG }} />
      </body>
    </html>
  );
}
