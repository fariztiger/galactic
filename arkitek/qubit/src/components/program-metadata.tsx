"use client";

/**
 * Publish the program's name and logo to Explorer.
 *
 * Explorer reads a program's icon from the Program Metadata Program account with
 * seed "metadata" — not from security.txt, which has no logo field. That account
 * must be created by the upgrade authority, so the only question is how it signs.
 * This panel builds the instruction in the browser and hands it to Phantom: no
 * keypair file, no CLI, no exported key.
 *
 * It can be run exactly once. If the account already exists the cluster rejects
 * the instruction, and PMP has no "update" path for an inline document — the
 * address is derived from the program id, so a second write is not possible
 * without closing it first. The panel says so before the button is pressed.
 */

import { useState } from "react";
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  PMP_PROGRAM_ID,
  TRANSACTION_BUDGET,
  canonicalAddress,
  estimateTransactionBytes,
  initializeAccounts,
  initializeData,
  programDataAddress,
  type MetadataDocument,
} from "@/lib/pmp";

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

const mono = { fontFamily: "ui-monospace, SFMono-Regular, monospace" } as const;

const inputStyle = {
  width: "100%",
  height: 36,
  padding: "0 12px",
  borderRadius: 8,
  border: "1px solid #2a2e3e",
  background: "#0f1219",
  color: "#e6e9f4",
  fontSize: 12,
  ...mono,
} as const;

interface Props {
  program: string;
  rpc: string;
  cluster: string;
  /** The connected wallet address, or null. It must be the upgrade authority. */
  wallet: string | null;
  onConnect: () => void;
}

type Phase = "idle" | "building" | "signing" | "sending" | "done" | "failed";

export function ProgramMetadata({ program, rpc, cluster, wallet, onConnect }: Props) {
  const [name, setName] = useState("QuBit");
  const [logo, setLogo] = useState(
    "https://raw.githubusercontent.com/fariztiger/galactic/main/arkitek/qubit/public/qubit-logo.png",
  );
  const [description, setDescription] = useState(
    "Post-quantum spend attestation on Solana. The chain stores the digest and a key hash; the Falcon-512 signature is verified off-chain, and the docs say so.",
  );
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);

  let programKey: PublicKey | null = null;
  let address: PublicKey | null = null;
  let document: MetadataDocument | null = null;
  let json = "";
  let estimate = 0;
  let tooBig = false;

  try {
    programKey = new PublicKey(program);
    address = canonicalAddress(programKey, "metadata");
    document = { name, logo, description } as MetadataDocument;
    json = JSON.stringify(document);
    estimate = estimateTransactionBytes(json);
    tooBig = estimate > TRANSACTION_BUDGET;
  } catch {
    programKey = null;
  }

  async function publish() {
    if (!programKey || !json) return;
    const provider = phantom();
    if (!provider) {
      setMessage("Phantom is not installed in this browser.");
      setPhase("failed");
      return;
    }
    try {
      setPhase("building");
      setMessage(null);
      setSignature(null);

      const publicKey = provider.publicKey ?? (await provider.connect()).publicKey;
      if (wallet && publicKey.toBase58() !== wallet) {
        throw new Error(`Phantom is on ${publicKey.toBase58()}, not the connected ${wallet}.`);
      }
      const connection = new Connection(rpc, "confirmed");
      const programData = await programDataAddress(programKey, (a) => connection.getAccountInfo(a));

      const { keys } = initializeAccounts({ program: programKey, programData, authority: publicKey });
      const instruction = new TransactionInstruction({
        programId: PMP_PROGRAM_ID,
        keys,
        data: initializeData(json),
      });

      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const transaction = new Transaction({
        feePayer: publicKey,
        blockhash,
        lastValidBlockHeight,
      }).add(instruction);

      setPhase("signing");
      const signed = await provider.signTransaction(transaction);

      setPhase("sending");
      const txSignature = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false });
      setSignature(txSignature);

      const confirmation = await connection.confirmTransaction(
        { signature: txSignature, blockhash, lastValidBlockHeight },
        "confirmed",
      );
      if (confirmation.value.err) {
        setMessage(`The cluster rejected it: ${JSON.stringify(confirmation.value.err)}`);
        setPhase("failed");
        return;
      }
      setMessage("Metadata account created. Explorer usually shows the new name and logo within a minute.");
      setPhase("done");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
      setPhase("failed");
    }
  }

  const busy = phase === "building" || phase === "signing" || phase === "sending";
  const connected = wallet !== null;

  return (
    <section style={{ marginTop: 28, borderTop: "1px solid #1d2130", paddingTop: 22 }}>
      <h2 style={{ fontSize: 14, letterSpacing: "0.02em", margin: "0 0 6px" }}>5 · Program name and logo</h2>
      <p style={{ color: "#8b93a7", fontSize: 12, lineHeight: 1.6, margin: "0 0 16px" }}>
        Explorer takes the icon beside a program&apos;s name from the Program Metadata Program, not from{" "}
        <code>security.txt</code> — that format has no <code>logo</code> field. Creating this account is a single
        upgrade-authority signature, and it can only be done once: the address is derived from the program id, so
        there is no second write.
      </p>

      <div style={{ display: "grid", gap: 10, maxWidth: 560 }}>
        <label style={{ fontSize: 11, color: "#8b93a7" }}>
          Name
          <input style={{ ...inputStyle, marginTop: 4 }} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label style={{ fontSize: 11, color: "#8b93a7" }}>
          Logo URL
          <input style={{ ...inputStyle, marginTop: 4 }} value={logo} onChange={(e) => setLogo(e.target.value)} />
        </label>
        <label style={{ fontSize: 11, color: "#8b93a7" }}>
          Description
          <textarea
            style={{ ...inputStyle, height: 64, paddingTop: 8, resize: "vertical" }}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      </div>

      <div style={{ marginTop: 12, fontSize: 11, color: "#8b93a7", ...mono }}>
        <div>metadata account: {address ? address.toBase58() : "—"}</div>
        <div style={{ color: tooBig ? "#ff8a8a" : "#8b93a7" }}>
          document: {json.length} bytes · transaction ≈ {estimate} / {TRANSACTION_BUDGET}
          {tooBig ? " — too large, shorten the description" : ""}
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 14 }}>
        {connected ? (
          <button
            type="button"
            onClick={publish}
            disabled={busy || tooBig || !programKey}
            style={{
              height: 38,
              padding: "0 18px",
              borderRadius: 8,
              border: "1px solid #2f6fed",
              background: busy ? "#1a2030" : "#2f6fed",
              color: "#fff",
              fontSize: 12,
              cursor: busy ? "default" : "pointer",
            }}
          >
            {phase === "building" && "Reading program…"}
            {phase === "signing" && "Waiting for Phantom…"}
            {phase === "sending" && "Sending…"}
            {(phase === "idle" || phase === "done" || phase === "failed") && "Publish name and logo"}
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnect}
            style={{
              height: 38,
              padding: "0 18px",
              borderRadius: 8,
              border: "1px solid #2f6fed",
              background: "#2f6fed",
              color: "#fff",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            Connect Phantom to publish
          </button>
        )}
        {message && (
          <span style={{ fontSize: 11, color: phase === "failed" ? "#ff8a8a" : "#7fd6a5", lineHeight: 1.5 }}>
            {message}
          </span>
        )}
      </div>

      {signature && (
        <p style={{ fontSize: 11, marginTop: 10, ...mono }}>
          <a
            href={`https://explorer.solana.com/tx/${signature}?cluster=${cluster}`}
            target="_blank"
            rel="noreferrer"
            style={{ color: "#7aa7ff" }}
          >
            {signature}
          </a>
        </p>
      )}

      <details style={{ marginTop: 14, fontSize: 11, color: "#8b93a7" }}>
        <summary style={{ cursor: "pointer" }}>What exactly gets written</summary>
        <pre style={{ ...mono, fontSize: 10, overflowX: "auto", color: "#b6bdd0", marginTop: 8 }}>{json || "—"}</pre>
      </details>
    </section>
  );
}
