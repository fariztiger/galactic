"use client";

import { ArrowUpRight, KeyRound, Ruler } from "lucide-react";

/**
 * The rest of the toolkit, shown where people look when they want to know what
 * else exists. Lifeline is the same track as this app — recovery keys — and
 * bobquantum supplies the size arithmetic the Attestation tab renders.
 */
const UTILITIES = [
  {
    id: "lifeline",
    icon: KeyRound,
    eyebrow: "RECOVERY UTILITY",
    name: "Lifeline",
    tagline: "Pre-register quantum-safe recovery keys",
    body:
      "Register a Falcon-512, ML-DSA-44 or SLH-DSA-128s key against your Solana account now, and prove the account with it after Ed25519 is withdrawn. Same track as QuBit: wallets and post-quantum signatures.",
    links: [
      { label: "Open Lifeline", href: "https://lifeline-pq.vercel.app", external: true },
      { label: "Source", href: "https://github.com/fariztiger/galactic/tree/main/src", external: true },
    ],
    featured: true,
  },
  {
    id: "bobquantum",
    icon: Ruler,
    eyebrow: "SDK",
    name: "bobquantum",
    tagline: "Post-quantum readiness and footprint maths",
    body:
      "The size table on the Attestation tab comes from here: Falcon-512 at 666 B fits a legacy transaction, ML-DSA-65 at 3,309 B does not, and a drill command that says so before you ship.",
    links: [
      { label: "Source", href: "https://github.com/The-Sovereign-Protocol/bobquantum", external: true },
      { label: "npm", href: "https://www.npmjs.com/package/bobquantum", external: true },
    ],
    featured: false,
  },
] as const;

export function Footer({ cluster }: { cluster: string }) {
  return (
    <footer className="ecosystem-footer">
      <div className="ecosystem-heading">
        <h2>Utilities</h2>
        <p>Separate tools from the same toolkit, wired into what this wallet does.</p>
      </div>
      <div className="ecosystem-grid">
        {UTILITIES.map((utility) => (
          <article key={utility.id} className={`ecosystem-card ${utility.featured ? "featured" : ""}`}>
            <div className="ecosystem-top">
              <span className="ecosystem-icon">
                <utility.icon size={18} />
              </span>
              <span className="ecosystem-eyebrow">{utility.eyebrow}</span>
            </div>
            <h3>{utility.name}</h3>
            <strong>{utility.tagline}</strong>
            <p>{utility.body}</p>
            <div className="ecosystem-links">
              {utility.links.map((link) => (
                <a key={link.label} href={link.href} target="_blank" rel="noreferrer">
                  {link.label} <ArrowUpRight size={12} />
                </a>
              ))}
            </div>
          </article>
        ))}
      </div>
      <div className="ecosystem-baseline">
        {/* Precise on purpose: the Falcon signature is verified off-chain, the digest is what the chain holds. */}
        <span>QuBit · {cluster} · Ed25519 on-chain, Falcon-512 verified off-chain, digest anchored on-chain</span>
        <span>
          <a href="/attest">Attest from the browser</a> · MIT · unaudited · demo build
        </span>
      </div>
    </footer>
  );
}
