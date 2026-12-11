"use client";

import { useCallback, useEffect, useState } from "react";
import { ActivityView, CreateWalletModal, MnemonicModal, Overview, SendModal, WalletsView } from "@/components/views";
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
    } catch (error) {
      announce("warn", error instanceof Error ? error.message : "Unable to load workspace.");
    } finally {
      setBusy(false);
    }
  }, [announce]);

  useEffect(() => {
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
    return (
      <div className="main-shell">
        <div className="main-content">
          <div className="empty-state">
            <h3>Waking the workspace…</h3>
            <p>{busy ? "Loading wallets and the devnet RPC." : "Nothing to show yet."}</p>
          </div>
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
