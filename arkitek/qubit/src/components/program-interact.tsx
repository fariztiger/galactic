"use client";

/**
 * Interact — the "read contract / write contract" half of the program inspector.
 *
 * The program is native (no Anchor), so there is no generated client. The wire
 * format is the one in `programs/qubit-programs/src/lib.rs`, and the instruction
 * and account encoders already live in `src/lib/registry.ts`; this panel only
 * adds the forms. A hand-written IDL for the same layout is in
 * `programs/qubit-programs/idl/qubit_programs.json`.
 *
 *   Read   the per-wallet Record PDA ["qubit", authority], decoded.
 *   Write  record_attestation (tag 0), consume (tag 1), bench_ntt (tag 2).
 *          Every write can be simulated first; sending is signed by Phantom.
 */

import { useState } from "react";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { decodeRecord, recordAddress, recordInstruction, type RegistryRecord } from "@/lib/registry";

const TAG_CONSUME = 1;
const TAG_BENCH = 2;
const NTT_Q = 12289;

interface PhantomProvider {
  isPhantom?: boolean;
  publicKey: PublicKey | null;
  connect: (options?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: PublicKey }>;
  signTransaction: (transaction: Transaction) => Promise<Transaction>;
}

function phantom(): PhantomProvider | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as { phantom?: { solana?: PhantomProvider }; solana?: PhantomProvider };
  const provider = scope.phantom?.solana ?? scope.solana;
  return provider?.isPhantom ? provider : null;
}

const short = (value: string, head = 8, tail = 6) =>
  value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;

const mono = { fontFamily: "ui-monospace, SFMono-Regular, monospace" } as const;

const inputStyle = {
  width: "100%",
  height: 36,
  padding: "0 12px",
  borderRadius: 8,
  border: "1px solid #2a2e3e",
  background: "#0f1219",
  color: "#e6e9f4",
  fontSize: 11,
  ...mono,
} as const;

const preStyle = {
  marginTop: 12,
  padding: 12,
  borderRadius: 8,
  background: "#0f1219",
  border: "1px solid #2a2e3e",
  color: "#dfe3f0",
  fontSize: 11,
  lineHeight: 1.7,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
} as const;

function hexToBytes(label: string, hex: string, length: number): Uint8Array {
  const clean = hex.trim().replace(/^0x/, "");
  if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length !== length * 2) {
    throw new Error(`${label} must be ${length * 2} hex characters (${length} bytes)`);
  }
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const randomHex = (length: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Numbers are exact here: q = 12289, so every product stays below 2^53. */
function powmod(base: number, exponent: number): number {
  let result = 1;
  let b = base % NTT_Q;
  let e = exponent;
  while (e > 0) {
    if (e % 2 === 1) result = (result * b) % NTT_Q;
    b = (b * b) % NTT_Q;
    e = Math.floor(e / 2);
  }
  return result;
}

/** Same search as the test harness: a primitive 1024th root of unity mod q. */
function primitiveRoot(): number {
  for (let c = 2; c < NTT_Q; c += 1) {
    if (powmod(c, 1024) === 1 && powmod(c, 512) === NTT_Q - 1) return c;
  }
  throw new Error("no primitive 1024th root of unity mod 12289");
}

type Kind = "record" | "consume" | "bench";

interface Props {
  program: string;
  rpc: string;
  cluster: string;
  connected: string | null;
  onConnect: (publicKey: string) => void;
}

export function ProgramInteract({ program, rpc, cluster, connected, onConnect }: Props) {
  const [authority, setAuthority] = useState("");
  const [record, setRecord] = useState<RegistryRecord | null | undefined>(undefined);
  const [recordPda, setRecordPda] = useState("");

  const [kind, setKind] = useState<Kind>("record");
  const [digest, setDigest] = useState("");
  const [pqKeyHash, setPqKeyHash] = useState("");
  const [nonce, setNonce] = useState("1");
  const [scheme, setScheme] = useState("falcon-512");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [simText, setSimText] = useState("");
  const [signature, setSignature] = useState("");

  const [verifyText, setVerifyText] = useState("");

  const target = authority.trim() || connected || "";

  async function connectWallet(): Promise<PublicKey> {
    const provider = phantom();
    if (!provider) throw new Error("Phantom is not installed in this browser.");
    const { publicKey } = provider.publicKey ? { publicKey: provider.publicKey } : await provider.connect();
    onConnect(publicKey.toBase58());
    return publicKey;
  }

  async function readRecord() {
    setError("");
    setBusy(true);
    try {
      if (!target) throw new Error("enter an authority address or connect Phantom");
      const programKey = new PublicKey(program);
      const pda = recordAddress(target, programKey);
      setRecordPda(pda.toBase58());
      const info = await new Connection(rpc, "confirmed").getAccountInfo(pda, "confirmed");
      if (!info) {
        setRecord(null);
        setNonce("1");
        return;
      }
      if (!info.owner.equals(programKey)) throw new Error(`${pda.toBase58()} is not owned by this program`);
      const decoded = decodeRecord(new Uint8Array(info.data));
      setRecord(decoded);
      if (decoded) setNonce(String(decoded.nonce + 1));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  /** Build the unsigned transaction for the selected instruction. */
  async function build(payer: PublicKey, connection: Connection): Promise<Transaction> {
    const programKey = new PublicKey(program);
    const tx = new Transaction();
    if (kind === "record") {
      const n = Number(nonce);
      tx.add(
        recordInstruction(
          { authority: payer, digest: digest.trim(), nonce: n, scheme, pqKeyHash: pqKeyHash.trim() },
          programKey,
        ),
      );
    } else if (kind === "consume") {
      const data = new Uint8Array(33);
      data[0] = TAG_CONSUME;
      data.set(hexToBytes("digest", digest, 32), 1);
      tx.add(
        new TransactionInstruction({
          programId: programKey,
          keys: [
            { pubkey: recordAddress(target || payer, programKey), isSigner: false, isWritable: true },
            { pubkey: payer, isSigner: true, isWritable: false },
          ],
          data: data as unknown as Buffer,
        }),
      );
    } else {
      const data = new Uint8Array(9);
      data[0] = TAG_BENCH;
      new DataView(data.buffer).setBigUint64(1, BigInt(primitiveRoot()), true);
      // forward + inverse NTT cost about 510k CU: above the 200k default per instruction.
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
      tx.add(
        new TransactionInstruction({
          programId: programKey,
          keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
          data: data as unknown as Buffer,
        }),
      );
    }
    tx.feePayer = payer;
    tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
    return tx;
  }

  async function simulate() {
    setError("");
    setSimText("");
    setSignature("");
    setBusy(true);
    try {
      const payer = await connectWallet();
      const connection = new Connection(rpc, "confirmed");
      const tx = await build(payer, connection);
      const { value } = await connection.simulateTransaction(tx);
      const lines = [
        value.err ? `FAILED: ${JSON.stringify(value.err)}` : "simulation succeeded",
        `compute units: ${value.unitsConsumed ?? "?"}`,
        "",
        ...(value.logs ?? []),
      ];
      setSimText(lines.join("\n"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    setError("");
    setSignature("");
    setBusy(true);
    try {
      const payer = await connectWallet();
      const provider = phantom();
      if (!provider) throw new Error("Phantom is not installed in this browser.");
      const connection = new Connection(rpc, "confirmed");
      const signed = await provider.signTransaction(await build(payer, connection));
      const sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false, maxRetries: 3 });
      setSignature(sig);
      for (let attempt = 0; attempt < 45; attempt += 1) {
        const status = (await connection.getSignatureStatuses([sig])).value[0];
        if (status?.err) throw new Error(`transaction failed: ${JSON.stringify(status.err)}`);
        if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      throw new Error(`not confirmed after 45 s; check ${sig} on the explorer before retrying`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function loadVerification() {
    setVerifyText("asking the OtterSec verification API…");
    try {
      const res = await fetch(`https://verify.osec.io/status/${program}`);
      const text = await res.text();
      setVerifyText(`HTTP ${res.status}\n${text.slice(0, 2000)}`);
    } catch (cause) {
      setVerifyText(`could not reach the API: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }

  const kinds: Array<[Kind, string]> = [
    ["record", "record_attestation"],
    ["consume", "consume"],
    ["bench", "bench_ntt"],
  ];

  return (
    <div className="panel" style={{ padding: 20, marginTop: 16 }}>
      <div className="panel-heading" style={{ marginBottom: 12 }}>
        <h2>4 · Interact with the program</h2>
        <span className="badge purple">{cluster}</span>
      </div>

      {/* ---- read ---- */}
      <p className="muted small" style={{ marginBottom: 8 }}>
        Read: the attestation record is a PDA of <code>[&quot;qubit&quot;, authority]</code>.
      </p>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
        <input
          value={authority}
          onChange={(event) => setAuthority(event.target.value)}
          placeholder={connected ?? "authority address (defaults to the connected wallet)"}
          spellCheck={false}
          style={{ ...inputStyle, flex: "1 1 340px", width: "auto" }}
        />
        <button className="button secondary" onClick={() => void readRecord()} disabled={busy}>
          Read record
        </button>
      </div>
      {record !== undefined && (
        <div style={preStyle}>
          {record === null
            ? `No record at ${short(recordPda, 10, 8)} yet — the first attestation must use nonce 1.`
            : [
                `record PDA   ${recordPda}`,
                `authority    ${record.authority}`,
                `nonce        ${record.nonce}`,
                `scheme       ${record.scheme}`,
                `consumed     ${record.consumed}`,
                `digest       ${record.digest}`,
                `pq key hash  ${record.pqKeyHash}`,
              ].join("\n")}
        </div>
      )}

      {/* ---- write ---- */}
      <p className="muted small" style={{ margin: "20px 0 8px" }}>
        Write: pick an instruction, simulate it, then sign with Phantom.
      </p>
      <div className="segmented" style={{ marginBottom: 14 }}>
        {kinds.map(([value, label]) => (
          <button
            key={value}
            className={kind === value ? "active" : ""}
            onClick={() => {
              setKind(value);
              setSimText("");
              setSignature("");
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {kind === "record" && (
        <div style={{ display: "grid", gap: 10 }}>
          <input value={digest} onChange={(e) => setDigest(e.target.value)} placeholder="digest — 64 hex chars (sha256 of the claim)" spellCheck={false} style={inputStyle} />
          <input value={pqKeyHash} onChange={(e) => setPqKeyHash(e.target.value)} placeholder="pq key hash — 64 hex chars" spellCheck={false} style={inputStyle} />
          <div style={{ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center" }}>
            <input value={nonce} onChange={(e) => setNonce(e.target.value)} placeholder="nonce" style={{ ...inputStyle, width: 110 }} />
            <select value={scheme} onChange={(e) => setScheme(e.target.value)} style={{ ...inputStyle, width: 150 }}>
              <option value="falcon-512">falcon-512 (1)</option>
              <option value="ml-dsa-44">ml-dsa-44 (2)</option>
            </select>
            <button
              className="button secondary small"
              onClick={() => {
                setDigest(randomHex(32));
                setPqKeyHash(randomHex(32));
              }}
            >
              Random test values
            </button>
            <span className="muted small">nonce = previous + 1 (Read record fills it in)</span>
          </div>
        </div>
      )}

      {kind === "consume" && (
        <div style={{ display: "grid", gap: 10 }}>
          <input value={digest} onChange={(e) => setDigest(e.target.value)} placeholder="digest to consume — must equal the recorded digest" spellCheck={false} style={inputStyle} />
          <div style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap" }}>
            <button className="button secondary small" disabled={!record} onClick={() => record && setDigest(record.digest)}>
              Use the recorded digest
            </button>
            <span className="muted small">Targets the record of the authority above. A digest can be consumed once.</span>
          </div>
        </div>
      )}

      {kind === "bench" && (
        <p className="muted small" style={{ lineHeight: 1.8 }}>
          Runs Falcon-512&apos;s NTT forward and inverse on-chain. No input: the root of unity is found in the browser
          and the transaction asks for 1.4M compute units. Simulate it to read the CU cost.
        </p>
      )}

      <div style={{ display: "flex", gap: 9, marginTop: 14, flexWrap: "wrap", alignItems: "center" }}>
        <button className="button secondary" onClick={() => void simulate()} disabled={busy}>
          Simulate
        </button>
        <button className="button primary" onClick={() => void send()} disabled={busy}>
          {busy ? "working…" : "Sign and send with Phantom"}
        </button>
        {connected && <span className="muted small">signing as {short(connected)}</span>}
      </div>

      {simText && <pre style={preStyle}>{simText}</pre>}
      {signature && (
        <p style={{ marginTop: 10 }}>
          <a
            className="text-button"
            href={`https://explorer.solana.com/tx/${signature}?cluster=${cluster}`}
            target="_blank"
            rel="noreferrer"
            style={{ ...mono, fontSize: 10.5 }}
          >
            {short(signature, 16, 8)} ↗
          </a>
        </p>
      )}
      {error && (
        <pre style={{ ...preStyle, background: "#1b1218", border: "1px solid #4a2530", color: "#ffb3c0" }}>{error}</pre>
      )}

      {/* ---- verified build status ---- */}
      <p className="muted small" style={{ margin: "22px 0 8px", lineHeight: 1.8 }}>
        Verified build: submitting it needs the Docker-based <code>solana-verify</code> CLI (see the workflow in
        <code> .github/workflows/qubit-verified-build.yml</code>). Once it has run, check the result here.
      </p>
      <button className="button secondary" onClick={() => void loadVerification()}>
        Check verification status
      </button>
      {verifyText && <pre style={preStyle}>{verifyText}</pre>}
    </div>
  );
}
