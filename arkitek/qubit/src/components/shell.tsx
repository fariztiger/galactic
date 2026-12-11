"use client";

import { Activity, ArrowLeftRight, Fingerprint, LayoutDashboard, ShieldCheck, Wallet } from "lucide-react";
import { Logo, SolanaIcon } from "./ui";
import type { ChainInfo } from "@/lib/types";

export type Page = "Overview" | "Wallets" | "Activity" | "Attestation";

const NAV: { name: Page; icon: typeof Wallet }[] = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "Wallets", icon: Wallet },
  { name: "Activity", icon: Activity },
  { name: "Attestation", icon: ShieldCheck },
];

export function Sidebar({ page, setPage, counts }: { page: Page; setPage: (p: Page) => void; counts: { wallets: number; activity: number } }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <Logo />
      </div>
      <div className="workspace-switch" style={{ cursor: "default" }}>
        <span className="workspace-symbol">Q</span>
        <span>
          <strong>Devnet workspace</strong>
          <small>
            Ed25519 + Falcon-512 <span>·</span> custodial demo
          </small>
        </span>
      </div>
      <div className="nav-label">WALLET</div>
      <nav>
        {NAV.map((item) => (
          <button key={item.name} className={`nav-item ${page === item.name ? "active" : ""}`} onClick={() => setPage(item.name)}>
            <item.icon size={18} />
            <span>{item.name}</span>
            {item.name === "Wallets" && <span className="nav-count">{counts.wallets}</span>}
            {item.name === "Activity" && counts.activity > 0 && <span className="nav-count">{counts.activity}</span>}
            {page === item.name && <i />}
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="quantum-promo">
          <div>
            <span className="promo-icon">
              <ShieldCheck size={17} />
            </span>
            <span>Two signatures, one spend</span>
          </div>
          <p>
            Solana verifies Ed25519 today.
            <br />
            Falcon-512 remembers tomorrow.
          </p>
          <button onClick={() => setPage("Attestation")}>
            Open the signature lab <ArrowLeftRight size={13} />
          </button>
          <a className="sidebar-sign" href="/attest">
            <ShieldCheck size={13} /> Sign a spend with Phantom
          </a>
          <a className="sidebar-sign" href="/program">
            <Fingerprint size={13} /> Program inspector
          </a>
        </div>
      </div>
    </aside>
  );
}

export function Topbar({ chain, onRefresh, busy }: { chain: ChainInfo | null; onRefresh: () => void; busy: boolean }) {
  const reachable = chain?.reachable ?? false;
  return (
    <header className="topbar">
      <div className="network-control">
        <span className={`network-button ${reachable ? "" : "offline"}`}>
          <SolanaIcon size={14} />
          <strong>{chain?.cluster ?? "devnet"}</strong>
          <i className={reachable ? "green-dot" : "amber-dot"} />
        </span>
      </div>
      <div className="topbar-actions">
        <span className="muted small">
          {chain ? (reachable ? `slot ${chain.slot ?? "—"} · ${chain.latencyMs ?? "—"} ms` : "RPC unreachable") : "connecting…"}
        </span>
        <a className="button secondary small" href="/attest">
          <ShieldCheck size={14} /> Sign with Phantom
        </a>
        <button className="button secondary small" onClick={onRefresh} disabled={busy}>
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </div>
    </header>
  );
}
