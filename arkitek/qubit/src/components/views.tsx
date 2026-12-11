"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet as WalletIcon,
} from "lucide-react";
import { QuantumArt, Sparkline } from "./charts";
import { Avatar, Badge, EmptyState, Modal, QuantumBadge, Spinner } from "./ui";
import { relativeTime, short, sol, type TransactionDto, type WalletDto, type WorkspaceDto } from "@/lib/types";
import { SCHEMES, type SchemeId } from "@/lib/footprint";

export function PageHeading({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="heading-actions">{children}</div>
    </div>
  );
}

export function ChainNotice({ workspace }: { workspace: WorkspaceDto }) {
  if (workspace.chain.reachable) return null;
  return (
    <div className="info-banner amber">
      <CircleAlert size={18} />
      <div>
        <strong>{workspace.chain.cluster} is unreachable from this server</strong>
        <p>
          Balances show <code>—</code> rather than a stale number, and spends are recorded with their Falcon-512
          attestation as <em>pending</em> so you can retry the moment the RPC answers.{" "}
          <span className="muted">{workspace.chain.error}</span>
        </p>
      </div>
    </div>
  );
}

export function WalletCard({
  wallet,
  onSend,
  onDelete,
  onAirdrop,
}: {
  wallet: WalletDto;
  onSend: (w: WalletDto) => void;
  onDelete: (w: WalletDto) => void;
  onAirdrop: (w: WalletDto) => void;
}) {
  const [copied, setCopied] = useState(false);
  const spec = SCHEMES[wallet.pqScheme];
  return (
    <article className="wallet-card purple">
      <div className="wallet-card-top">
        <span className="wallet-glyph purple">
          <WalletIcon size={19} />
        </span>
        <div className="wallet-identity">
          <button>{wallet.name}</button>
          <span>
            {short(wallet.address, 6, 6)}
            <button
              aria-label={`Copy ${wallet.name} address`}
              onClick={() => {
                navigator.clipboard?.writeText(wallet.address);
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              }}
            >
              {copied ? <Check size={11} /> : <Copy size={11} />}
            </button>
          </span>
        </div>
        <div className="wallet-menu">
          <button className="icon-button" aria-label={`${wallet.name} options`} onClick={() => onDelete(wallet)}>
            <Trash2 size={15} />
          </button>
        </div>
      </div>
      <div className="wallet-balance-row">
        <div>
          <span className="muted small">On-chain balance</span>
          <div className="wallet-balance">
            <strong>{sol(wallet.balanceLamports)}</strong>
            <span>SOL</span>
          </div>
          <p className="muted small">{wallet.balanceLamports === null ? "chain unreachable" : "read from the RPC"}</p>
        </div>
        <Sparkline color="#a386ff" variant={wallet.name.length % 3} />
      </div>
      <div className="wallet-footer">
        <QuantumBadge compact />
        <span className="wallet-type">
          <ShieldCheck size={12} />
          {spec.name} witness
        </span>
      </div>
      <div className="detail-actions" style={{ marginTop: 12 }}>
        <button className="button secondary small" onClick={() => onSend(wallet)}>
          <ArrowUpRight size={15} /> Send SOL
        </button>
        {wallet.cluster !== "mainnet-beta" && (
          <button className="button secondary small" onClick={() => onAirdrop(wallet)} title="Request 1 SOL from the devnet faucet">
            <ArrowDownLeft size={15} /> Faucet
          </button>
        )}
        <a className="button secondary small" href={`https://explorer.solana.com/address/${wallet.address}?cluster=${wallet.cluster}`} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> Explorer
        </a>
      </div>
    </article>
  );
}

function StatusBadge({ transaction }: { transaction: TransactionDto }) {
  if (transaction.status === "confirmed") return <Badge tone="green" dot>Confirmed</Badge>;
  if (transaction.status === "failed") return <Badge tone="amber" dot>Failed</Badge>;
  return <Badge tone="amber" dot>Pending</Badge>;
}

type AnchorState = { state: "checking" | "match" | "mismatch" | "error"; detail?: string };

export function TransactionTable({ transactions, onRetry, busy }: { transactions: TransactionDto[]; onRetry: (t: TransactionDto) => void; busy: boolean }) {
  const [anchors, setAnchors] = useState<Record<string, AnchorState>>({});

  async function checkAnchor(transaction: TransactionDto) {
    setAnchors((current) => ({ ...current, [transaction.id]: { state: "checking" } }));
    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "transaction.verifyAnchor", id: transaction.id }),
      });
      const data = await response.json();
      if (!response.ok || !data.anchor) throw new Error(data.error ?? "verification failed");
      const { match, digest, expected, error } = data.anchor as { match: boolean; digest: string | null; expected: string | null; error: string | null };
      setAnchors((current) => ({
        ...current,
        [transaction.id]: error
          ? { state: "error", detail: error }
          : { state: match ? "match" : "mismatch", detail: digest ?? expected ?? "" },
      }));
    } catch (error) {
      setAnchors((current) => ({
        ...current,
        [transaction.id]: { state: "error", detail: error instanceof Error ? error.message : "verification failed" },
      }));
    }
  }

  if (!transactions.length) {
    return <EmptyState title="Nothing sent yet" description="Create a wallet, fund it from the devnet faucet, and send your first attested transfer." />;
  }
  return (
    <div className="table-scroll">
      <table className="transaction-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Wallet</th>
            <th>Recipient</th>
            <th>Amount</th>
            <th>Chain</th>
            <th>Attestation</th>
            <th>On-chain anchor</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {transactions.map((t) => (
            <tr key={t.id}>
              <td className="muted">{relativeTime(t.createdAt)}</td>
              <td>{t.walletName}</td>
              <td>
                <code>{short(t.recipient, 6, 6)}</code>
              </td>
              <td>
                <strong>{sol(t.lamports)} SOL</strong>
              </td>
              <td>
                <StatusBadge transaction={t} />
              </td>
              <td>
                {t.attestationValid ? (
                  <span className="badge green">
                    <Check size={11} /> {SCHEMES[t.pqScheme].name}
                  </span>
                ) : (
                  <span className="badge amber">
                    <CircleAlert size={11} /> invalid
                  </span>
                )}
              </td>
              <td>
                <AnchorCell transaction={t} state={anchors[t.id]} onCheck={() => checkAnchor(t)} />
              </td>
              <td className="row-actions">
                {t.chainSignature ? (
                  <a className="text-button" href={`https://explorer.solana.com/tx/${t.chainSignature}?cluster=${t.walletId ? "devnet" : "devnet"}`} target="_blank" rel="noreferrer">
                    signature <ExternalLink size={11} />
                  </a>
                ) : t.status === "pending" ? (
                  <button className="text-button" onClick={() => onRetry(t)} disabled={busy}>
                    retry
                  </button>
                ) : (
                  <span className="muted small" title={t.error ?? undefined}>
                    {t.error ? short(t.error, 18, 0) : "—"}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AnchorCell({ transaction, state, onCheck }: { transaction: TransactionDto; state?: AnchorState; onCheck: () => void }) {
  if (!transaction.anchorDigest) return <span className="muted small">—</span>;
  const digest = transaction.anchorDigest.slice(0, 10);
  if (!transaction.chainSignature) return <span className="muted small" title="Anchored once the transaction lands">queued · {digest}…</span>;
  if (!state || state.state === "checking") {
    return (
      <button className="text-button" onClick={onCheck} disabled={state?.state === "checking"} title="Read the record back from the registry program">
        {state?.state === "checking" ? "checking…" : `${digest}… check`}
      </button>
    );
  }
  if (state.state === "match") {
    return (
      <span className="badge green" title={state.detail}>
        <Check size={11} /> anchored {digest}…
      </span>
    );
  }
  return (
    <span className="badge amber" title={state.detail}>
      <CircleAlert size={11} /> {state.state === "mismatch" ? "mismatch" : "unverified"}
    </span>
  );
}

export function Overview({
  workspace,
  setPage,
  onCreate,
  onSend,
  onDelete,
  onAirdrop,
  onRetry,
  busy,
}: {
  workspace: WorkspaceDto;
  setPage: (p: "Wallets" | "Activity" | "Attestation") => void;
  onCreate: () => void;
  onSend: (w: WalletDto) => void;
  onDelete: (w: WalletDto) => void;
  onAirdrop: (w: WalletDto) => void;
  onRetry: (t: TransactionDto) => void;
  busy: boolean;
}) {
  const known = workspace.wallets.filter((w) => w.balanceLamports !== null);
  const total = known.reduce((sum, w) => sum + (w.balanceLamports ?? 0), 0);
  const confirmed = workspace.transactions.filter((t) => t.status === "confirmed");
  const attested = workspace.transactions.filter((t) => t.attestationValid).length;
  const pending = workspace.transactions.filter((t) => t.status === "pending").length;

  return (
    <>
      <PageHeading title="Overview" description="A Solana wallet where every spend carries a post-quantum witness.">
        <button className="button secondary" onClick={() => setPage("Activity")}>
          <Clock3 size={16} /> Activity
        </button>
        <button className="button primary" onClick={onCreate}>
          <Plus size={17} /> Create wallet
        </button>
      </PageHeading>

      <ChainNotice workspace={workspace} />

      <section className="hero-banner">
        <div className="hero-copy">
          <div className="hero-eyebrow">
            <Sparkles size={13} /> TWO SIGNATURES, ONE SPEND
          </div>
          <h2>Ed25519 pays. Falcon witnesses.</h2>
          <p>
            Solana verifies Ed25519 today.
            <br />
            Every spend also carries a Falcon-512 attestation your server checks before it submits.
          </p>
          <button onClick={() => setPage("Attestation")}>
            Open the signature lab <ArrowUpRight size={15} />
          </button>
        </div>
        <QuantumArt />
        <div className="hero-tag">
          <span />
          Falcon-512 WITNESS
        </div>
      </section>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">
            Total balance <WalletIcon size={16} />
          </div>
          <div className="stat-value">
            {known.length ? sol(total) : "—"} <span className="stat-unit">SOL</span>
          </div>
          <div className="stat-bottom">
            <span className="green-dot" />
            <span>{known.length} of {workspace.wallets.length} wallets read from chain</span>
          </div>
          <Sparkline color="#8d73e7" variant={2} />
        </div>
        <div className="stat-card">
          <div className="stat-label">
            Wallets <WalletIcon size={16} />
          </div>
          <div className="stat-value">{workspace.wallets.length}</div>
          <div className="stat-bottom">
            <span className="green-dot" />
            <span>each with its own Falcon-512 key</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            Confirmed spends <CheckCircle2 size={16} />
          </div>
          <div className="stat-value">{confirmed.length}</div>
          <div className="stat-bottom">
            <span className="amber-dot" />
            <span>{pending} awaiting the network</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            Attestations verified <ShieldCheck size={16} />
          </div>
          <div className="stat-value">{attested}</div>
          <div className="stat-bottom">
            <span className="green-dot" />
            <span>re-checked on every page load</span>
          </div>
        </div>
      </div>

      <section className="wallets-section">
        <div className="section-heading">
          <h2>
            Your wallets <span className="count-badge">{workspace.wallets.length}</span>
          </h2>
          <div className="section-actions">
            <button className="text-button" onClick={() => setPage("Wallets")}>
              Manage <ArrowUpRight size={13} />
            </button>
          </div>
        </div>
        {workspace.wallets.length ? (
          <div className="wallet-grid">
            {workspace.wallets.map((wallet) => (
              <WalletCard key={wallet.id} wallet={wallet} onSend={onSend} onDelete={onDelete} onAirdrop={onAirdrop} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No wallets yet"
            description="A wallet is a BIP-39 phrase, a real Solana address, and a Falcon-512 key pair."
            action="Create your first wallet"
            onAction={onCreate}
          />
        )}
      </section>

      <section className="panel recent-panel">
        <div className="panel-heading">
          <h2>Recent activity</h2>
          <button className="text-button" onClick={() => setPage("Activity")}>
            View all
          </button>
        </div>
        <TransactionTable transactions={workspace.transactions.slice(0, 5)} onRetry={onRetry} busy={busy} />
      </section>

      <div className="dashboard-footer">
        <span>
          <ShieldCheck size={13} /> Ed25519 on-chain · Falcon-512 attestation off-chain
        </span>
        <span>
          <i className={workspace.chain.reachable ? "green-dot" : "amber-dot"} /> {workspace.chain.cluster}{" "}
          {workspace.chain.reachable ? "reachable" : "unreachable"}
          <span className="footer-separator">·</span> vault key from {workspace.env.vaultKey}
        </span>
      </div>
    </>
  );
}

export function WalletsView({
  workspace,
  onCreate,
  onSend,
  onDelete,
  onAirdrop,
}: {
  workspace: WorkspaceDto;
  onCreate: () => void;
  onSend: (w: WalletDto) => void;
  onDelete: (w: WalletDto) => void;
  onAirdrop: (w: WalletDto) => void;
}) {
  return (
    <>
      <PageHeading title="Wallets" description="Each wallet is a phrase, an address, and a Falcon-512 witness key.">
        <button className="button primary" onClick={onCreate}>
          <Plus size={17} /> Create wallet
        </button>
      </PageHeading>
      <ChainNotice workspace={workspace} />
      {workspace.wallets.length ? (
        <div className="wallet-grid">
          {workspace.wallets.map((wallet) => (
            <WalletCard key={wallet.id} wallet={wallet} onSend={onSend} onDelete={onDelete} onAirdrop={onAirdrop} />
          ))}
        </div>
      ) : (
        <EmptyState title="No wallets yet" description="Create one to get a real devnet address and a post-quantum key." action="Create wallet" onAction={onCreate} />
      )}
    </>
  );
}

export function ActivityView({ workspace, onRetry, busy }: { workspace: WorkspaceDto; onRetry: (t: TransactionDto) => void; busy: boolean }) {
  const [filter, setFilter] = useState<"all" | "confirmed" | "pending" | "failed">("all");
  const rows = useMemo(
    () => (filter === "all" ? workspace.transactions : workspace.transactions.filter((t) => t.status === filter)),
    [filter, workspace.transactions],
  );
  return (
    <>
      <PageHeading title="Activity" description="Every row has two proofs: a Solana signature and a Falcon-512 attestation." />
      <div className="filter-tabs">
        {(["all", "confirmed", "pending", "failed"] as const).map((tab) => (
          <button key={tab} className={filter === tab ? "active" : ""} onClick={() => setFilter(tab)}>
            {tab}
          </button>
        ))}
      </div>
      <section className="panel">
        <TransactionTable transactions={rows} onRetry={onRetry} busy={busy} />
      </section>
    </>
  );
}

export function CreateWalletModal({
  onClose,
  onSubmit,
  busy,
  error,
}: {
  onClose: () => void;
  onSubmit: (input: { name: string; scheme: SchemeId }) => void;
  busy: boolean;
  error: string | null;
}) {
  const [name, setName] = useState("");
  const [scheme, setScheme] = useState<SchemeId>("falcon-512");
  return (
    <Modal title="Create a wallet" subtitle="A BIP-39 phrase on the Solana path, plus a fresh post-quantum key." onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit({ name, scheme });
        }}
      >
        <label>
          Wallet name
          <input autoFocus required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Devnet treasury" />
        </label>
        <label>
          Post-quantum witness
          <select value={scheme} onChange={(e) => setScheme(e.target.value as SchemeId)}>
            <option value="falcon-512">Falcon-512 — 666 B signature, fits a legacy transaction</option>
            <option value="ml-dsa-44">ML-DSA-44 — 2,420 B signature, needs a v1 transaction</option>
          </select>
        </label>
        <p className="form-note">
          The Ed25519 key controls the address. The post-quantum key signs an off-chain spend claim, because Solana
          cannot verify Falcon-512 on-chain today.
        </p>
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy || !name.trim()}>
            {busy ? <Spinner /> : <Plus size={16} />} Create wallet
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function MnemonicModal({ mnemonic, address, onClose }: { mnemonic: string; address: string; onClose: () => void }) {
  const words = mnemonic.split(" ");
  return (
    <Modal title="Write these 24 words down" subtitle="Shown once. They recover the address in any Solana wallet." onClose={onClose} wide>
      <div className="address-box">
        <code>{address}</code>
      </div>
      <div className="feature-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))" }}>
        {words.map((word, index) => (
          <span key={`${word}-${index}`} className="badge">
            <span className="muted">{index + 1}</span> {word}
          </span>
        ))}
      </div>
      <p className="form-note">
        <KeyRound size={14} /> The phrase is stored sealed with AES-256-GCM so the demo can sign for you. A real wallet
        would never keep it on a server.
      </p>
      <div className="modal-actions">
        <button className="button primary" onClick={onClose}>
          I saved it
        </button>
      </div>
    </Modal>
  );
}

export function SendModal({
  wallets,
  initialWallet,
  onClose,
  onSubmit,
  busy,
  error,
}: {
  wallets: WalletDto[];
  initialWallet: WalletDto | null;
  onClose: () => void;
  onSubmit: (input: { walletId: string; recipient: string; sol: number }) => void;
  busy: boolean;
  error: string | null;
}) {
  const [walletId, setWalletId] = useState(initialWallet?.id ?? wallets[0]?.id ?? "");
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("0.01");
  const wallet = wallets.find((w) => w.id === walletId);
  return (
    <Modal
      title="Send SOL"
      subtitle={wallet ? `${wallet.name} · balance ${sol(wallet.balanceLamports)} SOL` : "Choose a wallet"}
      onClose={onClose}
    >
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit({ walletId, recipient: recipient.trim(), sol: Number(amount) });
        }}
      >
        <label>
          From
          <select value={walletId} onChange={(e) => setWalletId(e.target.value)}>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} — {sol(w.balanceLamports)} SOL
              </option>
            ))}
          </select>
        </label>
        <label>
          Recipient
          <input
            autoFocus
            required
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="base58 address"
            spellCheck={false}
          />
        </label>
        <label>
          Amount (SOL)
          <input required type="number" min="0.000000001" step="0.000000001" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <div className="form-callout">
          <ShieldCheck size={22} />
          <div>
            <strong>Attested before it is sent</strong>
            <p>
              The Falcon-512 signature over your spend claim is verified first. Only then is the Ed25519 transaction
              built and submitted to {wallet?.cluster ?? "devnet"}.
            </p>
          </div>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy || !wallet || !recipient.trim()}>
            {busy ? <Spinner /> : <ArrowUpRight size={16} />} Sign and send
          </button>
        </div>
      </form>
    </Modal>
  );
}
