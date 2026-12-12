"use client";

/**
 * Program inspector — the read/write tab a contract explorer gives you.
 *
 * Read is direct: the registry's account, its upgrade authority, and its
 * Program Metadata (PMP) `security` account, fetched with the official PMP
 * client and parsed back into the JSON that was uploaded.
 *
 * Write is honest about a real difference from EVM. A PMP upload is not one
 * `write(…)` call: the payload goes through a buffer account that is written in
 * chunks and grown with `extend` instructions, so it is several transactions
 * that must land in order. The official CLI builds exactly those transactions;
 * this page signs and submits them with Phantom, so the upgrade authority's key
 * never leaves the extension. Two tools, one key that stays put.
 *
 * Phantom also signs the fee payment, so the account in Phantom must be the
 * program's upgrade authority — the program will reject anything else.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import type { Address } from "@solana/kit";
import { ProgramInteract } from "@/components/program-interact";
import { ProgramMetadata } from "@/components/program-metadata";

const RPC = "https://api.devnet.solana.com";
const CLUSTER = "devnet";
const PMP_PROGRAM = "ProgM6JCCvbYkfKqJYHePx4xxSUSqJp7rh8Lyv7nk7S";
const DEFAULT_PROGRAM = "1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk";
const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";

interface PhantomProvider {
  isPhantom?: boolean;
  publicKey: PublicKey | null;
  connect: (options?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: PublicKey }>;
  disconnect: () => Promise<void>;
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

/** PMP canonical PDA: seeds are [program, utf8(seed) padded with zeros to 16 bytes]. */
function securityPda(program: string): string {
  const seed = new Uint8Array(16);
  seed.set(new TextEncoder().encode("security"));
  const [address] = PublicKey.findProgramAddressSync(
    [new PublicKey(program).toBuffer(), seed],
    new PublicKey(PMP_PROGRAM),
  );
  return address.toBase58();
}

type ProgramFacts = {
  owner: string;
  executable: boolean;
  dataLength: number;
  programData: string | null;
  authority: string | null;
  lastDeployedSlot: number | null;
};

function decodeProgram(account: { owner: PublicKey; executable: boolean; data: Uint8Array }): ProgramFacts {
  const facts: ProgramFacts = {
    owner: account.owner.toBase58(),
    executable: account.executable,
    dataLength: account.data.length,
    programData: null,
    authority: null,
    lastDeployedSlot: null,
  };
  if (account.owner.toBase58() !== UPGRADEABLE_LOADER || account.data.length < 36) return facts;
  // enum(u32) 2 = Program, then the programdata address.
  facts.programData = new PublicKey(account.data.slice(4, 36)).toBase58();
  return facts;
}

export default function ProgramPage() {
  const [program, setProgram] = useState(DEFAULT_PROGRAM);
  const [facts, setFacts] = useState<ProgramFacts | null>(null);
  const [pmpJson, setPmpJson] = useState<string | null>(null);
  const [pmpStatus, setPmpStatus] = useState("");
  const [connected, setConnected] = useState<string | null>(null);
  const [txs, setTxs] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const pda = useMemo(() => {
    try {
      return securityPda(program);
    } catch {
      return null;
    }
  }, [program]);

  useEffect(() => {
    const provider = phantom();
    if (!provider) return;
    void provider
      .connect({ onlyIfTrusted: true })
      .then(({ publicKey }) => setConnected(publicKey.toBase58()))
      .catch(() => {});
  }, []);

  const loadProgram = useCallback(async () => {
    setError("");
    setBusy(true);
    try {
      const connection = new Connection(RPC, "confirmed");
      const address = new PublicKey(program);
      const account = await connection.getAccountInfo(address, "confirmed");
      if (!account) throw new Error(`${program} does not exist on ${CLUSTER}`);
      const decoded = decodeProgram({ owner: account.owner, executable: account.executable, data: new Uint8Array(account.data) });
      if (decoded.programData) {
        const data = await connection.getAccountInfo(new PublicKey(decoded.programData), "confirmed");
        if (data && data.data.length >= 45) {
          // enum(u32) 3 = ProgramData, u64 slot, option<address> upgrade authority
          decoded.lastDeployedSlot = Number(new DataView(data.data.buffer, data.data.byteOffset).getBigUint64(4, true));
          const hasAuthority = data.data[12] === 1;
          decoded.authority = hasAuthority ? new PublicKey(data.data.slice(13, 45)).toBase58() : null;
        }
      }
      setFacts(decoded);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setFacts(null);
    } finally {
      setBusy(false);
    }
  }, [program]);

  const loadSecurity = useCallback(async () => {
    setError("");
    setPmpJson(null);
    setPmpStatus("fetching the PMP account…");
    try {
      // Both packages are large and only needed here, so they load on demand.
      const [{ createSolanaRpc }, { fetchMetadataContent, fetchAndParseMetadataContent }] = await Promise.all([
        import("@solana/kit"),
        import("@solana-program/program-metadata"),
      ]);
      const rpc = createSolanaRpc(RPC);
      // Kit brands addresses as `Address`; the string is the same string.
      const programAddress = program as Address;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const seed = "security" as any;
      const parsed = (await fetchAndParseMetadataContent(rpc, programAddress, seed)) as unknown;
      if (parsed && typeof parsed === "object") {
        setPmpJson(JSON.stringify(parsed, null, 2));
        setPmpStatus("read from the metadata account");
      } else {
        const text = await fetchMetadataContent(rpc, programAddress, seed);
        setPmpJson(text);
        setPmpStatus("read as raw text (not valid JSON)");
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setPmpStatus(`no readable metadata: ${message.slice(0, 200)}`);
    }
  }, [program]);

  async function connect() {
    setError("");
    const provider = phantom();
    if (!provider) {
      setError("Phantom is not installed in this browser.");
      return;
    }
    try {
      const { publicKey } = await provider.connect();
      setConnected(publicKey.toBase58());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Phantom refused the connection.");
    }
  }

  async function signAndSend() {
    setError("");
    setBusy(true);
    setSent([]);
    try {
      const provider = phantom();
      if (!provider) throw new Error("Phantom is not installed — nothing can sign.");
      if (!provider.publicKey) await provider.connect();
      const connection = new Connection(RPC, "confirmed");
      const lines = txs
        .split(/[\r\n]+/)
        .map((line) => line.trim())
        .filter(Boolean);
      if (!lines.length) throw new Error("paste at least one base64 transaction");

      const signatures: string[] = [];
      for (const [index, line] of lines.entries()) {
        const bytes = Uint8Array.from(atob(line), (char) => char.charCodeAt(0));
        const transaction = Transaction.from(bytes);
        if (!transaction.feePayer) throw new Error(`transaction ${index + 1} has no fee payer`);
        const signed = await provider.signTransaction(transaction);
        const signature = await connection.sendRawTransaction(signed.serialize(), {
          skipPreflight: false,
          maxRetries: 3,
        });
        for (let attempt = 0; attempt < 30; attempt++) {
          const { value } = await connection.getSignatureStatuses([signature]);
          const status = value[0];
          if (status?.err) throw new Error(`transaction ${index + 1} failed: ${JSON.stringify(status.err)}`);
          if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") break;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        signatures.push(signature);
      }
      setSent(signatures);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="main-shell">
      <div className="main-content" style={{ maxWidth: 940 }}>
        <div className="page-heading">
          <div>
            <h1>Program inspector</h1>
            <p>
              Read the registry&apos;s account and its Program Metadata, then sign PMP writes with Phantom — the upgrade
              authority never leaves the extension.
            </p>
          </div>
          <div className="heading-actions">
            <a className="button secondary" href="/">
              Back to the wallet
            </a>
          </div>
        </div>

        <div className="panel" style={{ padding: 20, marginBottom: 16 }}>
          <div className="panel-heading" style={{ marginBottom: 12 }}>
            <h2>1 · The program</h2>
            <span className={connected ? "badge green" : "badge gray"}>
              <i />
              {connected ? `Phantom ${short(connected)}` : "Phantom not connected"}
            </span>
          </div>
          <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
            <input
              value={program}
              onChange={(event) => {
                setProgram(event.target.value.trim());
                setFacts(null);
                setPmpJson(null);
                setPmpStatus("");
              }}
              spellCheck={false}
              style={{
                flex: "1 1 340px",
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
            <button className="button secondary" onClick={() => void loadProgram()} disabled={busy}>
              Load
            </button>
            {!connected && (
              <button className="button primary" onClick={() => void connect()} disabled={busy}>
                Connect Phantom
              </button>
            )}
          </div>

          {facts && (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, marginTop: 14 }}>
              <tbody>
                {[
                  ["owner", facts.owner],
                  ["executable", String(facts.executable)],
                  ["account size", `${facts.dataLength} bytes`],
                  ["programdata", facts.programData ?? "—"],
                  ["upgrade authority", facts.authority ?? "none (immutable)"],
                  ["last deployed slot", facts.lastDeployedSlot === null ? "—" : String(facts.lastDeployedSlot)],
                  ["security.txt PDA", pda ?? "—"],
                ].map(([label, value]) => (
                  <tr key={label}>
                    <td style={{ padding: "7px 12px 7px 0", color: "#858a9f", whiteSpace: "nowrap" }}>{label}</td>
                    <td style={{ padding: "7px 0", fontFamily: "ui-monospace, SFMono-Regular, monospace", wordBreak: "break-all" }}>
                      {value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {facts?.authority && connected && facts.authority !== connected && (
            <p className="muted small" style={{ marginTop: 12, lineHeight: 1.8 }}>
              Heads up: Phantom is <strong>{short(connected)}</strong> but the upgrade authority is{" "}
              <strong>{short(facts.authority)}</strong>. PMP canonical writes only accept the authority, so a write from
              this wallet will be rejected by the program.
            </p>
          )}
        </div>

        <div className="panel" style={{ padding: 20, marginBottom: 16 }}>
          <div className="panel-heading" style={{ marginBottom: 12 }}>
            <h2>2 · Its security.txt</h2>
            <span className="badge purple">PMP · seed &quot;security&quot;</span>
          </div>
          <button className="button secondary" onClick={() => void loadSecurity()} disabled={busy}>
            Read from chain
          </button>
          {pmpStatus && (
            <p className="muted small" style={{ marginTop: 10 }}>
              {pmpStatus}
            </p>
          )}
          {pmpJson && (
            <pre
              style={{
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
              }}
            >
              {pmpJson}
            </pre>
          )}
        </div>

        <div className="panel" style={{ padding: 20 }}>
          <div className="panel-heading" style={{ marginBottom: 12 }}>
            <h2>3 · Write, signed by Phantom</h2>
            <span className="badge gray">one transaction per line</span>
          </div>

          <p className="muted small" style={{ marginBottom: 12, lineHeight: 1.9 }}>
            A PMP upload is not a single call: the payload is written into a buffer account in chunks and grown with
            <code> extend</code>, so it is several transactions that must land in order. Generate them without sending
            anything — the CLI prints base64 instead of signing:
          </p>
          <pre
            style={{
              padding: 12,
              borderRadius: 8,
              background: "#0f1219",
              border: "1px solid #2a2e3e",
              color: "#bfc6da",
              fontSize: 10.5,
              lineHeight: 1.8,
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
            }}
          >
            {`npx @solana-program/program-metadata write security ${program} ./security.json \\
  --rpc ${RPC} --export ${connected ?? "<your-authority>"} \\
  --export-encoding base64 --tx-version legacy`}
          </pre>

          <textarea
            value={txs}
            onChange={(event) => setTxs(event.target.value)}
            rows={5}
            spellCheck={false}
            placeholder="paste the base64 transactions, one per line"
            style={{
              width: "100%",
              marginTop: 12,
              padding: "10px 12px",
              borderRadius: 8,
              border: "1px solid #2a2e3e",
              background: "#0f1219",
              color: "#e6e9f4",
              fontFamily: "ui-monospace, SFMono-Regular, monospace",
              fontSize: 10.5,
              resize: "vertical",
            }}
          />

          <div style={{ display: "flex", gap: 9, marginTop: 12, flexWrap: "wrap", alignItems: "center" }}>
            <button className="button primary" onClick={() => void signAndSend()} disabled={busy || !connected}>
              {busy ? "working…" : "Sign and send with Phantom"}
            </button>
            <span className="muted small">Phantom must hold the upgrade authority to sign these.</span>
          </div>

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

          {sent.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <p className="muted small">{sent.length} transaction(s) confirmed.</p>
              {sent.map((signature, index) => (
                <p key={signature} style={{ marginTop: 6 }}>
                  <a
                    className="text-button"
                    href={`https://explorer.solana.com/tx/${signature}?cluster=${CLUSTER}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: 10.5 }}
                  >
                    {index + 1}. {short(signature, 16, 8)} ↗
                  </a>
                </p>
              ))}
            </div>
          )}
        </div>

        <ProgramInteract
          program={program}
          rpc={RPC}
          cluster={CLUSTER}
          connected={connected}
          onConnect={setConnected}
        />

        <ProgramMetadata
          program={program}
          rpc={RPC}
          cluster={CLUSTER}
          wallet={connected}
          onConnect={() => {
            const provider = phantom();
            if (!provider) return;
            void provider
              .connect()
              .then(({ publicKey }) => setConnected(publicKey.toBase58()))
              .catch(() => {});
          }}
        />
      </div>
    </div>
  );
}
