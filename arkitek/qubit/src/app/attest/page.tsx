"use client";

/**
 * Attest from the browser.
 *
 * The wallet app signs server-side, which means whoever talks to devnet holds
 * the key — and that is the machine the whole thing has to run on. This page
 * inverts that for the demo: the keypair is pasted here, the Falcon-512
 * signature, the digest and the Solana transaction are all produced in the
 * browser, and the transaction goes straight from this tab to devnet.
 *
 * Nothing is posted to our server. There is no server call on this page at all:
 * the only network traffic is JSON-RPC to the cluster you pick.
 *
 * What it does prove: a spend carrying a post-quantum attestation lands on
 * devnet, and the record account holds the digest of exactly the bytes that were
 * signed. What it does not prove: that the chain verified the Falcon signature —
 * it did not, and cannot at 255k CU per NTT (see docs/PHASE4.md).
 */

import { useState } from "react";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { falcon512 } from "@noble/post-quantum/falcon.js";
import { base58Decode } from "@/lib/bytes";
import { DOMAINS, claimBytes, type SpendClaim } from "@/lib/footprint";
import { decodeRecord, programId, recordAddress, recordInstruction } from "@/lib/registry";

const RPC = "https://api.devnet.solana.com";
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Result = {
  authority: string;
  nonce: number;
  digest: string;
  claim: SpendClaim;
  signatureBytes: number;
  signature: string;
  slot: number | null;
  recordAddress: string;
  onChainDigest: string | null;
  onChainNonce: number | null;
  match: boolean;
};

function parseKeypair(text: string): Keypair {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("paste a keypair first");
  // Playground and solana-keygen both export a JSON array of 64 bytes.
  if (trimmed.startsWith("[")) return Keypair.fromSecretKey(new Uint8Array(JSON.parse(trimmed) as number[]));
  return Keypair.fromSecretKey(base58Decode(trimmed));
}

export default function AttestPage() {
  const [keypairText, setKeypairText] = useState("");
  const [recipient, setRecipient] = useState("");
  const [lamports, setLamports] = useState("1000");
  const [status, setStatus] = useState<string>("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError("");
    setResult(null);
    setStatus("");
    try {
      const payer = parseKeypair(keypairText);
      const authority = payer.publicKey;
      const connection = new Connection(RPC, "confirmed");

      setStatus("reading the balance…");
      const balance = await connection.getBalance(authority);
      if (balance === 0) throw new Error(`${authority.toBase58()} has no devnet SOL`);

      const to = recipient.trim() ? new PublicKey(recipient.trim()) : authority;
      const amount = Number(lamports);
      if (!Number.isInteger(amount) || amount <= 0) throw new Error("lamports must be a positive whole number");

      setStatus("reading the attestation record…");
      const registry = programId();
      const recordPk = recordAddress(authority, registry);
      const existingAccount = await connection.getAccountInfo(recordPk);
      const existing = existingAccount ? decodeRecord(new Uint8Array(existingAccount.data)) : null;
      const nonce = existing ? existing.nonce + 1 : 1;

      const claim: SpendClaim = {
        domain: DOMAINS.spend,
        cluster: "devnet",
        wallet: authority.toBase58(),
        recipient: to.toBase58(),
        lamports: amount,
        nonce: crypto.randomUUID(),
        issuedAt: new Date().toISOString(),
      };
      const digest = hex(sha256(claimBytes(claim)));

      setStatus("signing the claim with Falcon-512…");
      const witness = falcon512.keygen();
      const signature = falcon512.sign(claimBytes(claim), witness.secretKey);
      // Verified here, before anything is sent: the chain will not do this for us.
      if (!falcon512.verify(signature, claimBytes(claim), witness.publicKey)) throw new Error("the Falcon signature did not verify locally");
      const pqKeyHash = hex(sha256(witness.publicKey));

      setStatus("building and signing the transaction…");
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const transaction = new Transaction({ feePayer: authority, recentBlockhash: blockhash })
        .add(SystemProgram.transfer({ fromPubkey: authority, toPubkey: to, lamports: amount }))
        .add(recordInstruction({ authority, digest, nonce, scheme: "falcon-512", pqKeyHash }, registry));
      transaction.sign(payer);

      setStatus("sending to devnet…");
      const txSignature = await connection.sendRawTransaction(transaction.serialize(), { skipPreflight: false, maxRetries: 3 });

      setStatus("waiting for confirmation…");
      let slot: number | null = null;
      for (let attempt = 0; attempt < 40; attempt++) {
        const { value } = await connection.getSignatureStatuses([txSignature]);
        const entry = value[0];
        if (entry?.err) throw new Error(`transaction failed on-chain: ${JSON.stringify(entry.err)}`);
        if (entry?.confirmationStatus === "confirmed" || entry?.confirmationStatus === "finalized") {
          slot = entry.slot ?? null;
          break;
        }
        if ((await connection.getBlockHeight("confirmed")) > lastValidBlockHeight) throw new Error("transaction expired before confirmation");
        await sleep(500);
      }
      if (slot === null) throw new Error("timed out waiting for confirmation");

      setStatus("reading the record back from the program…");
      const written = await connection.getAccountInfo(recordPk, "confirmed");
      const decoded = written ? decodeRecord(new Uint8Array(written.data)) : null;

      setResult({
        authority: authority.toBase58(),
        nonce,
        digest,
        claim,
        signatureBytes: signature.length,
        signature: txSignature,
        slot,
        recordAddress: recordPk.toBase58(),
        onChainDigest: decoded?.digest ?? null,
        onChainNonce: decoded?.nonce ?? null,
        match: decoded?.digest === digest,
      });
      setStatus("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "48px 24px", lineHeight: 1.6 }}>
      <h1 style={{ fontSize: 28, fontWeight: 600, marginBottom: 8 }}>Attest a spend from the browser</h1>
      <p style={{ opacity: 0.75, marginBottom: 24 }}>
        The keypair stays in this tab. The Falcon-512 signature, the digest and the Solana transaction are all built
        here, and the only network traffic is JSON-RPC to devnet.
      </p>

      <p style={{ background: "#fff3cd", border: "1px solid #e0c068", borderRadius: 8, padding: "12px 14px", fontSize: 14, marginBottom: 24 }}>
        This page asks for a secret key, which is a thing a page should almost never do. It is devnet-only and the
        key never leaves this tab — but treat what you paste as exposed. A throwaway wallet is safest: generate one
        below and fund it from <a href="https://faucet.solana.com" target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>faucet.solana.com</a>.
        The Playground wallet that deployed the program also works, if you accept that it is the program's upgrade
        authority and its key would then live in this page.
      </p>

      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <label style={{ display: "block", fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Keypair — JSON array or base58</label>
        <button
          onClick={() => {
            const fresh = Keypair.generate();
            setKeypairText(JSON.stringify(Array.from(fresh.secretKey)));
            setRecipient(fresh.publicKey.toBase58());
          }}
          style={{ background: "none", border: 0, padding: 0, fontSize: 13, textDecoration: "underline", cursor: "pointer" }}
        >
          generate a throwaway wallet
        </button>
      </div>
      <textarea
        value={keypairText}
        onChange={(event) => setKeypairText(event.target.value)}
        rows={3}
        spellCheck={false}
        placeholder='[12,34,...] or 4vJ9JU1b…'
        style={{ width: "100%", fontFamily: "monospace", fontSize: 12, padding: 10, border: "1px solid #ccc", borderRadius: 8, marginBottom: 16 }}
      />

      <div style={{ display: "flex", gap: 12, marginBottom: 24 }}>
        <div style={{ flex: 2 }}>
          <label style={{ display: "block", fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Recipient (blank = yourself)</label>
          <input
            value={recipient}
            onChange={(event) => setRecipient(event.target.value)}
            placeholder="a devnet address"
            spellCheck={false}
            style={{ width: "100%", fontFamily: "monospace", fontSize: 12, padding: 10, border: "1px solid #ccc", borderRadius: 8 }}
          />
        </div>
        <div style={{ flex: 1 }}>
          <label style={{ display: "block", fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Lamports</label>
          <input
            value={lamports}
            onChange={(event) => setLamports(event.target.value)}
            inputMode="numeric"
            style={{ width: "100%", fontSize: 14, padding: 10, border: "1px solid #ccc", borderRadius: 8 }}
          />
        </div>
      </div>

      <button
        onClick={send}
        disabled={busy}
        style={{ background: busy ? "#999" : "#111", color: "#fff", border: 0, borderRadius: 8, padding: "12px 20px", fontSize: 15, cursor: busy ? "default" : "pointer" }}
      >
        {busy ? "working…" : "Sign and send"}
      </button>

      {status ? <p style={{ marginTop: 16, fontSize: 14, opacity: 0.75 }}>{status}</p> : null}

      {error ? (
        <p style={{ marginTop: 16, background: "#fde8e8", border: "1px solid #e0a0a0", borderRadius: 8, padding: "12px 14px", fontSize: 14 }}>
          {error}
        </p>
      ) : null}

      {result ? (
        <section style={{ marginTop: 28 }}>
          <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>
            {result.match ? "✓ the record on-chain holds this digest" : "✗ the record does not match"}
          </h2>
          <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
            <tbody>
              {[
                ["authority", result.authority],
                ["recipient / lamports", `${result.claim.recipient} / ${result.claim.lamports}`],
                ["falcon-512 signature", `${result.signatureBytes} bytes, verified in this tab`],
                ["claim nonce", result.claim.nonce],
                ["digest (signed bytes)", result.digest],
                ["record account", result.recordAddress],
                ["nonce written", String(result.nonce)],
                ["nonce read back", String(result.onChainNonce)],
                ["digest read back", result.onChainDigest ?? "(no record)"],
                ["transaction", result.signature],
                ["slot", String(result.slot)],
              ].map(([label, value]) => (
                <tr key={label}>
                  <td style={{ padding: "6px 12px 6px 0", opacity: 0.6, whiteSpace: "nowrap", verticalAlign: "top" }}>{label}</td>
                  <td style={{ padding: "6px 0", fontFamily: "monospace", wordBreak: "break-all" }}>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <p style={{ marginTop: 18, fontSize: 13, opacity: 0.75 }}>
            <a href={`https://explorer.solana.com/tx/${result.signature}?cluster=devnet`} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
              the transaction
            </a>
            {" · "}
            <a href={`https://explorer.solana.com/address/${result.recordAddress}?cluster=devnet`} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
              the record account
            </a>
            {" · "}
            <a href={`https://explorer.solana.com/address/${programId().toBase58()}?cluster=devnet`} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
              the program
            </a>
          </p>

          <details style={{ marginTop: 18, fontSize: 13 }}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>the claim, as canonical bytes</summary>
            <pre style={{ background: "#f5f5f5", padding: 12, borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
              {Object.entries(result.claim).map(([key, value]) => `${key}: ${value}`).join("\n")}
            </pre>
            <p style={{ opacity: 0.7 }}>
              sha256 of these fields pipe-joined in this order is the digest above. Anyone can recompute it — that is the
              point, and it is why the chain only needs to hold 32 bytes.
            </p>
          </details>

          <p style={{ marginTop: 18, fontSize: 12, opacity: 0.6 }}>
            The chain recorded that an attestation exists for this wallet, at this nonce, with this digest. It did not
            verify the Falcon signature: that happened in this tab, and the compute measurement in docs/PHASE4.md is why
            it cannot happen on-chain today.
          </p>
        </section>
      ) : null}

      <p style={{ marginTop: 32, fontSize: 13, opacity: 0.6 }}>
        Balance shown in lamports: devnet only. Program <code>{safeProgramId()}</code>.
      </p>
    </main>
  );
}

function safeProgramId(): string {
  try {
    return programId().toBase58();
  } catch {
    return "not configured";
  }
}
