"use client";

/**
 * Sign a spend — from a real wallet.
 *
 * Two ways to be the signer:
 *   1. Phantom. The extension holds the key, this page asks it to sign, and the
 *      signed transaction goes straight to devnet from this tab. Nothing about
 *      the private key ever reaches our server, because there is no server call
 *      on this page at all.
 *   2. A pasted keypair, for people reviewing this without an extension.
 *
 * Either way the post-quantum part is the same: a fresh Falcon-512 key signs the
 * canonical claim bytes, the signature is verified HERE (the chain will not do
 * it), and the hash of the Falcon public key plus the claim digest are written
 * into the on-chain record by the registry program. The transaction carries the
 * transfer and the attestation in one atomic instruction pair.
 *
 * What this proves: a spend carrying a post-quantum witness lands on devnet, and
 * the record account holds the digest of exactly the bytes that were signed.
 * What it does not prove: that the chain verified the Falcon signature. It did
 * not, and cannot at 255k CU per NTT — see docs/PHASE4.md.
 */

import { useCallback, useEffect, useState } from "react";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { falcon512 } from "@noble/post-quantum/falcon.js";
import { base58Decode, isValidAddress } from "@/lib/bytes";
import { DOMAINS, claimBytes, claimPreimage, type SpendClaim } from "@/lib/footprint";
import { decodeRecord, programId, recordAddress, recordInstruction } from "@/lib/registry";

const RPC = "https://api.devnet.solana.com";
const CLUSTER = "devnet";

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const short = (value: string, head = 6, tail = 4) =>
  value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;

/** The slice of Phantom's provider API this page uses. */
interface PhantomProvider {
  isPhantom?: boolean;
  publicKey: PublicKey | null;
  connect: (options?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: PublicKey }>;
  disconnect: () => Promise<void>;
  signTransaction: (transaction: Transaction) => Promise<Transaction>;
  on?: (event: string, handler: (payload: { publicKey?: PublicKey }) => void) => void;
  off?: (event: string, handler: (payload: { publicKey?: PublicKey }) => void) => void;
}

function phantom(): PhantomProvider | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as { phantom?: { solana?: PhantomProvider }; solana?: PhantomProvider };
  const provider = scope.phantom?.solana ?? scope.solana;
  return provider?.isPhantom ? provider : null;
}

type Signer =
  | { kind: "phantom"; address: string }
  | { kind: "keypair"; address: string; keypair: Keypair }
  | null;

type Result = {
  authority: string;
  via: string;
  nonce: number;
  digest: string;
  lamports: number;
  recipient: string;
  claim: SpendClaim;
  falconSignatureBytes: number;
  falconKeyHash: string;
  slot: number | null;
  signature: string;
  record: string;
  onChainDigest: string | null;
  onChainNonce: number | null;
  match: boolean;
};

function parseKeypair(text: string): Keypair {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("paste a keypair first");
  if (trimmed.startsWith("[")) return Keypair.fromSecretKey(new Uint8Array(JSON.parse(trimmed) as number[]));
  return Keypair.fromSecretKey(base58Decode(trimmed));
}

export default function AttestPage() {
  const [hasPhantom, setHasPhantom] = useState(false);
  const [connected, setConnected] = useState<string | null>(null);
  const [mode, setMode] = useState<"phantom" | "keypair">("phantom");
  const [keypairText, setKeypairText] = useState("");
  const [recipient, setRecipient] = useState("");
  const [lamports, setLamports] = useState("1000");
  const [balance, setBalance] = useState<bigint | null>(null);
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  // Phantom injects the provider after the document loads, so probe for it and
  // restore an existing connection quietly rather than asking again on reload.
  useEffect(() => {
    const provider = phantom();
    setHasPhantom(Boolean(provider));
    if (!provider) return;
    void provider
      .connect({ onlyIfTrusted: true })
      .then(({ publicKey }) => setConnected(publicKey.toBase58()))
      .catch(() => {
        /* not trusted yet — the button is the way in */
      });
  }, []);

  const signerAddress = mode === "phantom" ? connected : null;

  const refreshBalance = useCallback(async (address: string) => {
    try {
      const connection = new Connection(RPC, "confirmed");
      const value = await connection.getBalance(new PublicKey(address));
      setBalance(BigInt(value));
    } catch {
      setBalance(null);
    }
  }, []);

  useEffect(() => {
    if (signerAddress) void refreshBalance(signerAddress);
  }, [signerAddress, refreshBalance]);

  async function connectPhantom() {
    setError("");
    const provider = phantom();
    if (!provider) {
      setError("Phantom is not installed in this browser. Install it from phantom.app, or use the keypair tab.");
      return;
    }
    try {
      const { publicKey } = await provider.connect();
      setConnected(publicKey.toBase58());
      setMode("phantom");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Phantom refused the connection.");
    }
  }

  async function disconnectPhantom() {
    await phantom()?.disconnect().catch(() => {});
    setConnected(null);
    setBalance(null);
  }

  function generateThrowaway() {
    const fresh = Keypair.generate();
    setKeypairText(JSON.stringify(Array.from(fresh.secretKey)));
    setMode("keypair");
    setError("");
  }

  async function copy(value: string) {
    await navigator.clipboard?.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function send() {
    setBusy(true);
    setError("");
    setResult(null);
    setStatus("");
    try {
      const connection = new Connection(RPC, "confirmed");

      setStatus("finding the signer…");
      let authority: PublicKey;
      let keypair: Keypair | null = null;
      let provider: PhantomProvider | null = null;
      if (mode === "phantom") {
        provider = phantom();
        if (!provider) throw new Error("Phantom is not available — switch to the keypair tab.");
        const { publicKey } = provider.publicKey ? { publicKey: provider.publicKey } : await provider.connect();
        authority = publicKey;
        setConnected(publicKey.toBase58());
      } else {
        keypair = parseKeypair(keypairText);
        authority = keypair.publicKey;
      }

      setStatus("reading the balance…");
      const available = await connection.getBalance(authority, "confirmed");
      if (available === 0) {
        throw new Error(
          `${authority.toBase58()} has 0 devnet SOL. Fund it at faucet.solana.com — and in Phantom, Testnet Mode must be on with "Solana Devnet" selected (Settings → Developer Settings → Testnet Mode), not "Solana Testnet".`,
        );
      }

      const to = recipient.trim() ? new PublicKey(recipient.trim()) : authority;
      if (!isValidAddress(to.toBase58())) throw new Error("that recipient is not a Solana address");
      const amount = Number(lamports);
      if (!Number.isInteger(amount) || amount <= 0) throw new Error("lamports must be a positive whole number");

      setStatus("reading the attestation record…");
      const registry = programId();
      const recordPk = recordAddress(authority, registry);
      const existingAccount = await connection.getAccountInfo(recordPk, "confirmed");
      const existing = existingAccount ? decodeRecord(new Uint8Array(existingAccount.data)) : null;
      const nonce = existing ? existing.nonce + 1 : 1;

      const claim: SpendClaim = {
        domain: DOMAINS.spend,
        cluster: CLUSTER,
        wallet: authority.toBase58(),
        recipient: to.toBase58(),
        lamports: amount,
        nonce: crypto.randomUUID(),
        issuedAt: new Date().toISOString(),
      };
      const claimBytesValue = claimBytes(claim);
      const digest = hex(sha256(claimBytesValue));

      setStatus("signing the claim with Falcon-512…");
      const witness = falcon512.keygen();
      const falconSignature = falcon512.sign(claimBytesValue, witness.secretKey);
      // Checked here, in this tab, before anything is sent: the chain will not.
      if (!falcon512.verify(falconSignature, claimBytesValue, witness.publicKey)) {
        throw new Error("the Falcon-512 signature did not verify locally — refusing to anchor it");
      }
      const falconKeyHash = hex(sha256(witness.publicKey));

      setStatus("building the transaction…");
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const transaction = new Transaction({ feePayer: authority, recentBlockhash: blockhash })
        .add(SystemProgram.transfer({ fromPubkey: authority, toPubkey: to, lamports: amount }))
        .add(recordInstruction({ authority, digest, nonce, scheme: "falcon-512", pqKeyHash: falconKeyHash }, registry));

      setStatus(mode === "phantom" ? "waiting for Phantom to sign…" : "signing the transaction…");
      if (provider) {
        const signed = await provider.signTransaction(transaction);
        const raw = signed.serialize();
        setStatus("sending to devnet…");
        const signature = await connection.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 3 });
        await finish(connection, signature, { claim, digest, nonce, falconKeyHash, signatureBytes: falconSignature.length, authority, to, amount, recordPk, registry, via: "Phantom" });
      } else if (keypair) {
        transaction.sign(keypair);
        setStatus("sending to devnet…");
        const signature = await connection.sendRawTransaction(transaction.serialize(), { skipPreflight: false, maxRetries: 3 });
        await finish(connection, signature, { claim, digest, nonce, falconKeyHash, signatureBytes: falconSignature.length, authority, to, amount, recordPk, registry, via: "pasted keypair" });
      } else {
        throw new Error("no signer");
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  async function finish(
    connection: Connection,
    signature: string,
    ctx: {
      claim: SpendClaim;
      digest: string;
      nonce: number;
      falconKeyHash: string;
      signatureBytes: number;
      authority: PublicKey;
      to: PublicKey;
      amount: number;
      recordPk: PublicKey;
      registry: PublicKey;
      via: string;
    },
  ) {
    setStatus("waiting for confirmation…");
    let slot: number | null = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      const { value } = await connection.getSignatureStatuses([signature]);
      const status = value[0];
      if (status?.err) throw new Error(`devnet rejected the transaction: ${JSON.stringify(status.err)}`);
      if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") {
        slot = status.slot;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    setStatus("reading the record back from the chain…");
    const written = await connection.getAccountInfo(ctx.recordPk, "confirmed");
    const decoded = written ? decodeRecord(new Uint8Array(written.data)) : null;

    setResult({
      authority: ctx.authority.toBase58(),
      via: ctx.via,
      nonce: ctx.nonce,
      digest: ctx.digest,
      lamports: ctx.amount,
      recipient: ctx.to.toBase58(),
      claim: ctx.claim,
      falconSignatureBytes: ctx.signatureBytes,
      falconKeyHash: ctx.falconKeyHash,
      slot,
      signature,
      record: ctx.recordPk.toBase58(),
      onChainDigest: decoded?.digest ?? null,
      onChainNonce: decoded?.nonce ?? null,
      match: decoded?.digest === ctx.digest,
    });
    setStatus("");
    if (slot === null) {
      throw new Error(`the transaction was sent but has not confirmed yet — check ${signature.slice(0, 16)}… on the explorer`);
    }
  }

  const sol = balance === null ? null : Number(balance) / 1e9;

  return (
    <div className="main-shell">
      <div className="main-content" style={{ maxWidth: 940 }}>
        <div className="page-heading">
          <div>
            <h1>Sign a spend</h1>
            <p>
              Ed25519 pays. Falcon-512 witnesses. The signature is checked in this tab; the digest it covers is written
              on {CLUSTER} by the registry program.
            </p>
          </div>
          <div className="heading-actions">
            <a className="button secondary" href="/">
              Back to the wallet
            </a>
          </div>
        </div>

        <div className="panel" style={{ padding: 20, marginBottom: 16 }}>
          <div className="panel-heading" style={{ marginBottom: 14 }}>
            <h2>1 · Who signs</h2>
            <span className="badge purple">your key, your browser</span>
          </div>

          <div style={{ display: "flex", gap: 9, marginBottom: 16, flexWrap: "wrap" }}>
            <button
              className={`button ${mode === "phantom" ? "primary" : "secondary"}`}
              onClick={() => {
                setMode("phantom");
                setError("");
              }}
            >
              Phantom
            </button>
            <button
              className={`button ${mode === "keypair" ? "primary" : "secondary"}`}
              onClick={() => {
                setMode("keypair");
                setError("");
              }}
            >
              Paste a keypair
            </button>
          </div>

          {mode === "phantom" ? (
            connected ? (
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span className="green-dot" />
                <strong style={{ fontSize: 12 }}>{short(connected, 8, 6)}</strong>
                <button className="text-button" onClick={() => void copy(connected)}>
                  {copied ? "copied" : "copy address"}
                </button>
                <span className="badge gray">{sol === null ? "balance unknown" : `${sol} SOL`}</span>
                {sol === 0 && (
                  <a className="button small secondary" href="https://faucet.solana.com/" target="_blank" rel="noreferrer">
                    Get devnet SOL
                  </a>
                )}
                <button className="text-button" onClick={() => void disconnectPhantom()}>
                  disconnect
                </button>
              </div>
            ) : (
              <div>
                <button className="button primary" onClick={() => void connectPhantom()} disabled={busy}>
                  Connect Phantom
                </button>
                <p className="muted small" style={{ marginTop: 12, lineHeight: 1.9 }}>
                  {hasPhantom
                    ? "Phantom is installed in this browser."
                    : "Phantom was not detected — install it from phantom.app, or use the keypair tab."}
                  <br />
                  In Phantom: Settings → Developer Settings → turn <strong>Testnet Mode</strong> on, then select{" "}
                  <strong>Solana Devnet</strong>. Testnet Mode also offers <em>Solana Testnet</em>, which is a different
                  cluster — the registry program is only on devnet.
                </p>
              </div>
            )
          ) : (
            <div>
              <label style={{ display: "block", fontSize: 11, fontWeight: 600, marginBottom: 7, color: "#c9cde0" }}>
                Keypair — JSON array or base58
              </label>
              <textarea
                value={keypairText}
                onChange={(event) => setKeypairText(event.target.value)}
                rows={3}
                spellCheck={false}
                placeholder="[12,34,…] or 4vJ9JU1b…"
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 8,
                  border: "1px solid #2a2e3e",
                  background: "#0f1219",
                  color: "#e6e9f4",
                  fontFamily: "ui-monospace, SFMono-Regular, monospace",
                  fontSize: 11,
                  resize: "vertical",
                }}
              />
              <div style={{ display: "flex", gap: 9, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
                <button className="button secondary" onClick={generateThrowaway}>
                  Generate a throwaway wallet
                </button>
                <span className="muted small">
                  The key stays in this tab. Treat anything you paste as exposed — a throwaway is safest.
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="panel" style={{ padding: 20, marginBottom: 16 }}>
          <div className="panel-heading" style={{ marginBottom: 14 }}>
            <h2>2 · What it pays</h2>
            <span className="badge gray">{CLUSTER}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) minmax(0,1fr)", gap: 12 }}>
            <div>
              <label style={{ display: "block", fontSize: 11, fontWeight: 600, marginBottom: 7, color: "#c9cde0" }}>
                Recipient — blank pays yourself
              </label>
              <input
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
                placeholder="a devnet address"
                spellCheck={false}
                style={{
                  width: "100%",
                  height: 38,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #2a2e3e",
                  background: "#0f1219",
                  color: "#e6e9f4",
                  fontFamily: "ui-monospace, SFMono-Regular, monospace",
                  fontSize: 11,
                }}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 11, fontWeight: 600, marginBottom: 7, color: "#c9cde0" }}>
                Lamports
              </label>
              <input
                value={lamports}
                onChange={(event) => setLamports(event.target.value)}
                inputMode="numeric"
                style={{
                  width: "100%",
                  height: 38,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #2a2e3e",
                  background: "#0f1219",
                  color: "#e6e9f4",
                  fontSize: 11,
                }}
              />
            </div>
          </div>
        </div>

        <div className="panel" style={{ padding: 20 }}>
          <div className="panel-heading" style={{ marginBottom: 14 }}>
            <h2>3 · Sign, send, read it back</h2>
            <span className="badge purple">1 transfer + 1 record_attestation</span>
          </div>

          <button className="button primary" onClick={() => void send()} disabled={busy || (mode === "phantom" && !connected)}>
            {busy ? "working…" : mode === "phantom" ? "Sign with Phantom" : "Sign and send"}
          </button>
          {mode === "phantom" && !connected && (
            <span className="muted small" style={{ marginLeft: 10 }}>
              connect first
            </span>
          )}
          {status && (
            <p className="muted small" style={{ marginTop: 12 }}>
              <span className="loading-dot" style={{ marginRight: 7 }} />
              {status}
            </p>
          )}
          {error && (
            <pre
              style={{
                marginTop: 14,
                padding: 12,
                borderRadius: 8,
                background: "#1b1218",
                border: "1px solid #4a2530",
                color: "#ffb3c0",
                fontSize: 11,
                lineHeight: 1.75,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {error}
            </pre>
          )}

          {result && (
            <div style={{ marginTop: 18 }}>
              <div style={{ display: "flex", gap: 9, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
                <span className={`badge ${result.match ? "green" : "amber"}`}>
                  <i />
                  {result.match ? "the record on-chain holds this digest" : "record read back does not match"}
                </span>
                {result.slot !== null && <span className="badge gray">slot {result.slot}</span>}
                <span className="badge gray">signed by {result.via}</span>
              </div>

              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                <tbody>
                  {[
                    ["transaction", result.signature],
                    ["record account", result.record],
                    ["signer", result.authority],
                    ["recipient", result.recipient],
                    ["lamports", String(result.lamports)],
                    ["claim digest", result.digest],
                    ["digest on chain", result.onChainDigest ?? "—"],
                    ["nonce", `signed ${result.nonce}, on chain ${result.onChainNonce ?? "—"}`],
                    ["Falcon key hash", result.falconKeyHash],
                    ["Falcon signature", `${result.falconSignatureBytes} bytes, verified in this tab`],
                    ["claim canonical bytes", `${claimBytes(result.claim).length} bytes`],
                    ["claim preimage", claimPreimage(result.claim)],
                  ].map(([label, value]) => (
                    <tr key={label}>
                      <td style={{ padding: "7px 12px 7px 0", color: "#858a9f", whiteSpace: "nowrap", verticalAlign: "top" }}>
                        {label}
                      </td>
                      <td
                        style={{
                          padding: "7px 0",
                          fontFamily: "ui-monospace, SFMono-Regular, monospace",
                          wordBreak: "break-all",
                          color: "#dfe3f0",
                        }}
                      >
                        {value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <p className="muted small" style={{ marginTop: 12, lineHeight: 1.9 }}>
                Recompute the digest yourself — the record holds only the hash, so this is the preimage that produced
                it:
                <br />
                <code style={{ wordBreak: "break-all" }}>
                  printf &apos;%s&apos; &apos;{claimPreimage(result.claim)}&apos; | sha256sum
                </code>
              </p>
              <div style={{ display: "flex", gap: 9, marginTop: 14, flexWrap: "wrap" }}>
                <button className="button secondary small" onClick={() => void copy(claimPreimage(result.claim))}>
                  copy the preimage
                </button>
                <a
                  className="button secondary small"
                  href={`https://explorer.solana.com/tx/${result.signature}?cluster=${CLUSTER}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  transaction on the explorer
                </a>
                <a
                  className="button secondary small"
                  href={`https://explorer.solana.com/address/${result.record}?cluster=${CLUSTER}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  record account
                </a>
              </div>
            </div>
          )}
        </div>

        <p className="muted small" style={{ marginTop: 18, lineHeight: 1.9 }}>
          The registry program is <code>{programId().toBase58()}</code> on {CLUSTER}. The chain stores the digest and
          your Falcon public key hash — it does not, and cannot, verify the Falcon signature itself. That verification
          happens here, before the transaction is sent.
        </p>
      </div>
    </div>
  );
}
