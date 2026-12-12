"use client";

/**
 * The name, description and icon Explorer shows beside a program come from a Program
 * Metadata Program account with seed "security" — a JSON document of the same shape as
 * the binary security.txt format, which itself has no logo field. Explorer does not
 * read the "metadata" seed for this; that one holds arbitrary data. Two things make that account awkward enough to be worth a panel of its own:
 *
 *  1. PMP does not create it. Its `initialize` documents that the account "must be
 *     a PDA derived from the program ID and the seed" and "must have lamports
 *     (pre-funded account)", and `allocate` only ever creates Buffer::LEN bytes,
 *     so the real sequence is fund -> allocate -> extend -> initialize, with sizes
 *     that come from Rust `size_of` constants.
 *  2. It can be created once. The address is derived from the program id, and PMP
 *     has no update path for an inline document, so a wrong size or a wrong
 *     encoding is permanent for this program.
 *
 * Hand-building that sequence in a browser, untested, on a one-shot account is a bad
 * trade. This panel therefore does what it can verify: it derives the address, reads
 * whether the account exists yet, and hands over the command whose authors maintain
 * the encodings.
 */

import { useEffect, useMemo, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";

const SEED_BYTES = 16;

function padded(seed: string): Buffer {
  const raw = Buffer.from(seed, "utf8");
  const out = Buffer.alloc(SEED_BYTES);
  raw.copy(out);
  return out;
}

interface Props {
  program: string;
  rpc: string;
  cluster: string;
}

type State = "unknown" | "absent" | "present" | "error";

export function ProgramMetadata({ program, rpc, cluster }: Props) {
  const [state, setState] = useState<State>("unknown");
  const [detail, setDetail] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const info = useMemo(() => {
    try {
      const programKey = new PublicKey(program);
      const metadataPda = PublicKey.findProgramAddressSync(
        [programKey.toBuffer(), padded("security")],
        new PublicKey("ProgM6JCCvbYkfKqJYHePx4xxSUSqJp7rh8Lyv7nk7S"),
      )[0];
      const command = `npx @solana-program/program-metadata@latest write security ${program} programs/qubit-programs/security.json --rpc ${rpc} --keypair <authority-keypair.json>`;
      return { metadataPda, command };
    } catch {
      return null;
    }
  }, [program, rpc]);

  useEffect(() => {
    if (!info) return;
    let cancelled = false;
    const connection = new Connection(rpc, "confirmed");
    connection
      .getAccountInfo(info.metadataPda)
      .then((account) => {
        if (cancelled) return;
        if (!account) {
          setState("absent");
          setDetail("no account at that address yet");
        } else {
          setState("present");
          setDetail(`${account.data.length} bytes, owner ${account.owner.toBase58().slice(0, 8)}…`);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState("error");
        setDetail(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [info, rpc]);

  async function copy() {
    if (!info) return;
    try {
      await navigator.clipboard.writeText(info.command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  const mono = { fontFamily: "ui-monospace, SFMono-Regular, monospace" } as const;

  return (
    <section style={{ marginTop: 28, borderTop: "1px solid #1d2130", paddingTop: 22 }}>
      <h2 style={{ fontSize: 14, letterSpacing: "0.02em", margin: "0 0 6px" }}>5 · Program name and logo</h2>

      <p style={{ color: "#8b93a7", fontSize: 12, lineHeight: 1.6, margin: "0 0 14px", maxWidth: 620 }}>
        Explorer takes the icon beside a program&apos;s name from the Program Metadata Program, not from{" "}
        <code>security.txt</code> — that format has no <code>logo</code> field. The account can be created{" "}
        <strong>once</strong>: its address is derived from the program id, and there is no update path for an inline
        document.
      </p>

      <div style={{ fontSize: 11, color: "#8b93a7", display: "grid", gap: 6, maxWidth: 620, ...mono }}>
        <div>
          metadata account:{" "}
          {info ? (
            <a
              href={`https://explorer.solana.com/address/${info.metadataPda.toBase58()}?cluster=${cluster}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: "#7aa7ff" }}
            >
              {info.metadataPda.toBase58()}
            </a>
          ) : (
            "—"
          )}
        </div>
        <div>
          status:{" "}
          <span style={{ color: state === "present" ? "#7fd6a5" : state === "error" ? "#ff8a8a" : "#d5b26b" }}>
            {state === "unknown" && "reading…"}
            {state === "absent" && "not created"}
            {state === "present" && "exists — Explorer will render it"}
            {state === "error" && "could not read"}
          </span>
          {detail ? <span style={{ color: "#6f7789" }}> · {detail}</span> : null}
        </div>
      </div>

      <p style={{ color: "#8b93a7", fontSize: 12, lineHeight: 1.6, margin: "16px 0 8px", maxWidth: 620 }}>
        The sequence the CLI performs is <code>fund → allocate → extend → initialize</code>; building those four
        instructions here, untested, against an account that cannot be created twice, is how a program loses its
        chance at an icon. The payload lives in{" "}
        <code>programs/qubit-programs/security.json</code> and the official CLI writes it:
      </p>

      <pre
        style={{
          ...mono,
          fontSize: 10.5,
          lineHeight: 1.55,
          background: "#0f1219",
          border: "1px solid #2a2e3e",
          borderRadius: 8,
          padding: "10px 12px",
          overflowX: "auto",
          margin: "0 0 10px",
          color: "#b6bdd0",
          maxWidth: 720,
        }}
      >
        {info ? info.command : "—"}
      </pre>

      <button
        type="button"
        onClick={copy}
        style={{
          height: 34,
          padding: "0 14px",
          borderRadius: 8,
          border: "1px solid #2f6fed",
          background: copied ? "#1a2030" : "#2f6fed",
          color: "#fff",
          fontSize: 11.5,
          cursor: "pointer",
        }}
      >
        {copied ? "Copied" : "Copy command"}
      </button>

      <p style={{ color: "#6f7789", fontSize: 11, lineHeight: 1.6, margin: "14px 0 0", maxWidth: 620 }}>
        Run it where the authority keypair exists — a Codespace, not this tab. It costs roughly 0.03 SOL of rent, and
        it is the only write this account will ever accept.
      </p>
    </section>
  );
}
