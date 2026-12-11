"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ActivityView,
  CreateWalletModal,
  MnemonicModal,
  Overview,
  PageHeading,
  SendModal,
  WalletsView,
} from "@/components/views";
import { AttestationLab } from "@/components/lab";
import { Footer } from "@/components/footer";
import { Sidebar, Topbar, type Page } from "@/components/shell";
import type { SchemeId } from "@/lib/footprint";
import type { TransactionDto, WalletDto, WorkspaceDto } from "@/lib/types";

export default function Home() {
  const [workspace, setWorkspace] = useState<WorkspaceDto | null>(null);
  const [page, setPage] = useState<Page>("Overview");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendWallet, setSendWallet] = useState<WalletDto | null>(null);
  const [mnemonic, setMnemonic] = useState<{ phrase: string; address: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const announce = useCallback((tone: "ok" | "warn", text: string) => {
    setNotice({ tone, text });
    setTimeout(() => setNotice(null), 6000);
  }, []);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/workspace", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to load workspace.");
      setWorkspace(data as WorkspaceDto);
      setLoadError(null);
    } catch (error) {
      const text = error instanceof Error ? error.message : "Unable to load workspace.";
      setLoadError(text);
      announce("warn", text);
    } finally {
      setBusy(false);
    }
  }, [announce]);

  useEffect(() => {
    // Tells layout.tsx's inline watchdog that the bundle actually ran, so it can
    // distinguish "slow network" from "JavaScript never executed".
    document.body.dataset.booted = "1";
    void load();
  }, [load]);

  async function post(body: Record<string, unknown>) {
    const response = await fetch("/api/workspace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Request failed.");
    return data;
  }

  async function createWallet(input: { name: string; scheme: SchemeId }) {
    setBusy(true);
    setCreateError(null);
    try {
      const data = await post({ action: "wallet.create", ...input });
      setWorkspace(data.workspace as WorkspaceDto);
      setCreateOpen(false);
      setMnemonic({ phrase: data.mnemonic as string, address: data.address as string });
      announce("ok", "Wallet created — real devnet address, fresh Falcon-512 key.");
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "Unable to create wallet.");
    } finally {
      setBusy(false);
    }
  }

  async function send(input: { walletId: string; recipient: string; sol: number }) {
    setBusy(true);
    setSendError(null);
    try {
      const data = (await post({ action: "transaction.spend", ...input })) as WorkspaceDto;
      setWorkspace(data);
      const latest = data.transactions[0];
      setSendOpen(false);
      if (latest?.status === "confirmed") announce("ok", `Confirmed on ${data.chain.cluster}: ${latest.chainSignature?.slice(0, 16)}…`);
      else announce("warn", latest?.error ?? "Attested and queued — the RPC did not confirm it yet.");
      setPage("Activity");
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Unable to send.");
    } finally {
      setBusy(false);
    }
  }

  async function airdrop(wallet: WalletDto) {
    setBusy(true);
    try {
      setWorkspace((await post({ action: "wallet.airdrop", id: wallet.id, sol: 1 })) as WorkspaceDto);
      announce("ok", `Faucet sent 1 SOL to ${wallet.name}.`);
    } catch (error) {
      announce("warn", error instanceof Error ? error.message : "Faucet request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function retry(transaction: TransactionDto) {
    setBusy(true);
    try {
      setWorkspace((await post({ action: "transaction.retry", id: transaction.id })) as WorkspaceDto);
      announce("ok", "Retried — check the status.");
    } catch (error) {
      announce("warn", error instanceof Error ? error.message : "Retry failed.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(wallet: WalletDto) {
    if (!window.confirm(`Delete ${wallet.name}? Its keys are removed from this demo store.`)) return;
    setBusy(true);
    try {
      setWorkspace((await post({ action: "wallet.delete", id: wallet.id })) as WorkspaceDto);
      announce("ok", `${wallet.name} deleted.`);
    } catch (error) {
      announce("warn", error instanceof Error ? error.message : "Unable to delete wallet.");
    } finally {
      setBusy(false);
    }
  }

  const openSend = (wallet: WalletDto | null) => {
    setSendWallet(wallet);
    setSendError(null);
    setSendOpen(true);
  };

  if (!workspace) {
    // Not a bare line of text on a black page: this is the first thing anyone
    // sees, and if the workspace call fails it has to say so and offer a way on.
    return (
      <div className="main-shell">
        <div className="main-content">
          <PageHeading title="QuBit" description="A Solana wallet where every spend carries a post-quantum witness." />
          {loadError ? (
            <div className="panel" style={{ borderColor: "#4a2530", background: "#1b1218", padding: 20 }}>
              <h3 style={{ fontSize: 15, fontWeight: 600, color: "#ffb9c6" }}>The workspace did not load</h3>
              <p className="muted" style={{ marginTop: 8, lineHeight: 1.8 }}>
                The page rendered, so this is the API call — not the bundle. The server said:
              </p>
              <pre
                style={{
                  marginTop: 12,
                  padding: 12,
                  borderRadius: 8,
                  background: "#120d11",
                  border: "1px solid #3a2028",
                  color: "#ffb3c0",
                  fontSize: 11,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {loadError}
              </pre>
              <div style={{ display: "flex", gap: 9, marginTop: 15, flexWrap: "wrap" }}>
                <button className="button primary" onClick={() => void load()} disabled={busy}>
                  Try again
                </button>
                <a className="button secondary" href="/attest">
                  Use the signing page instead
                </a>
              </div>
              <p className="muted small" style={{ marginTop: 12, lineHeight: 1.8 }}>
                <code>/attest</code> does not touch the database: it signs in this tab and sends straight to devnet, so
                it works even when the store is empty or unreachable.
              </p>
            </div>
          ) : (
            <div className="empty-state">
              <h3>Talking to devnet…</h3>
              <p>{busy ? "Loading the workspace and reading balances." : "Waiting for the first response."}</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="main-shell">
      <Sidebar page={page} setPage={setPage} counts={{ wallets: workspace.wallets.length, activity: workspace.transactions.length }} />
      <main className="main-content">
        <Topbar chain={workspace.chain} onRefresh={load} busy={busy} />
        {page === "Overview" && (
          <Overview
            workspace={workspace}
            setPage={setPage}
            onCreate={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
            onSend={openSend}
            onDelete={remove}
            onAirdrop={airdrop}
            onRetry={retry}
            busy={busy}
          />
        )}
        {page === "Wallets" && (
          <WalletsView
            workspace={workspace}
            onCreate={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
            onSend={openSend}
            onDelete={remove}
            onAirdrop={airdrop}
          />
        )}
        {page === "Activity" && <ActivityView workspace={workspace} onRetry={retry} busy={busy} />}
        {page === "Attestation" && <AttestationLab wallets={workspace.wallets} />}
        <Footer cluster={workspace.chain.cluster} />
      </main>

      {notice && <div className={`toast ${notice.tone === "warn" ? "warn" : ""}`}>{notice.text}</div>}
      {createOpen && (
        <CreateWalletModal onClose={() => setCreateOpen(false)} onSubmit={createWallet} busy={busy} error={createError} />
      )}
      {sendOpen && (
        <SendModal
          wallets={workspace.wallets}
          initialWallet={sendWallet}
          onClose={() => setSendOpen(false)}
          onSubmit={send}
          busy={busy}
          error={sendError}
        />
      )}
      {mnemonic && <MnemonicModal mnemonic={mnemonic.phrase} address={mnemonic.address} onClose={() => setMnemonic(null)} />}
    </div>
  );
}
