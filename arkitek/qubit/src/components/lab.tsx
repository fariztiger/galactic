"use client";

import { useState } from "react";
import { Check, CheckCircle2, Copy, Fingerprint, Info, ShieldCheck, X } from "lucide-react";
import { Badge, Spinner } from "./ui";
import { PageHeading } from "./views";
import { SCHEMES, footprint, type Footprint, type SchemeId } from "@/lib/footprint";
import type { WalletDto } from "@/lib/types";

interface LabResult {
  scheme: SchemeId;
  signature: string;
  signatureBytes: number;
  publicKeyBytes: number;
  publicKey: string;
  address: string;
  valid: boolean;
  tamperCheck: boolean;
  footprint: Footprint;
  claim: { domain: string; issuedAt: string; nonce: string };
}

export function AttestationLab({ wallets }: { wallets: WalletDto[] }) {
  const [walletId, setWalletId] = useState(wallets[0]?.id ?? "");
  const [message, setMessage] = useState("Approve release of the devnet escrow to Bob.");
  const [result, setResult] = useState<LabResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function sign() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/attest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ walletId: walletId || wallets[0]?.id, message }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to attest.");
      setResult(data as LabResult);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to attest.");
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  const wallet = wallets.find((w) => w.id === walletId) ?? wallets[0];

  return (
    <>
      <PageHeading title="Attestation" description="Sign with a real Falcon-512 key, verify it, and see what it would cost a transaction." />
      <section className="panel signature-lab">
        <div className="panel-heading">
          <div>
            <h2>Signature lab</h2>
            <p>Live cryptography — no fixtures, no placeholder hex.</p>
          </div>
          <Badge tone="purple">FALCON-512 · FN-DSA</Badge>
        </div>
        <div className="signature-lab-grid">
          <div className="form">
            <label>
              Signing wallet
              <select value={walletId || wallets[0]?.id || ""} onChange={(e) => setWalletId(e.target.value)}>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} — {SCHEMES[w.pqScheme].name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Message
              <textarea rows={3} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
            </label>
            <button className="button primary" onClick={sign} disabled={busy || !wallet}>
              {busy ? <Spinner /> : <Fingerprint size={17} />} Sign and verify
            </button>
            {error && <p className="form-error">{error}</p>}
            <p className="form-note">
              <Info size={14} /> Domain: <code>Qubit:message-attestation:v1</code>. The domain is part of the signed
              bytes, so a lab signature can never be replayed as a spend approval.
            </p>
          </div>

          <div className="signature-output">
            {result ? (
              <>
                <div className={`signature-valid ${result.valid ? "" : "invalid"}`}>
                  {result.valid ? <CheckCircle2 size={19} /> : <X size={19} />}
                  {result.valid ? "Signature verified" : "Signature rejected"}
                  <span>{SCHEMES[result.scheme].name}</span>
                </div>
                <label>Signature (base64, {result.signatureBytes} bytes)</label>
                <code className="truncate">{result.signature}</code>
                <div className="detail-actions">
                  <button
                    className="text-button"
                    onClick={() => {
                      navigator.clipboard?.writeText(result.signature);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1600);
                    }}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy signature"}
                  </button>
                  <span className="badge amber">
                    {result.tamperCheck ? "tampered message verified?!" : "tampered message rejected"}
                  </span>
                </div>
                <div className="security-metrics" style={{ marginTop: 18 }}>
                  <div className="panel">
                    <Fingerprint size={20} />
                    <span>Public key</span>
                    <strong>
                      {result.publicKeyBytes} <em>bytes</em>
                    </strong>
                    <small>The wallet's long-lived witness key</small>
                  </div>
                  <div className="panel">
                    <ShieldCheck size={20} />
                    <span>Signature</span>
                    <strong>
                      {result.signatureBytes} <em>bytes</em>
                    </strong>
                    <small>variable length, upper bound 666</small>
                  </div>
                  <div className="panel">
                    <CheckCircle2 size={20} />
                    <span>Legacy tx budget</span>
                    <strong>
                      {result.footprint.legacy.headroom} <em>B free</em>
                    </strong>
                    <small>{result.footprint.verdict === "fits-legacy" ? "fits a 1,232-byte transaction" : "needs a v1 transaction"}</small>
                  </div>
                </div>
              </>
            ) : (
              <div className="signature-placeholder">
                <Fingerprint size={37} />
                <strong>Your signature appears here</strong>
                <p>
                  Signed with this wallet's sealed Falcon-512 secret,
                  <br />
                  verified with its public key on the server.
                </p>
              </div>
            )}
          </div>
        </div>
        <div className="security-disclaimer">
          <Info size={15} />
          <p>
            These are off-chain attestations. Solana verifies Ed25519 signatures today; Falcon-512 can only be checked
            by a program that implements it, which is why this build uses it as a witness rather than as the account key.
          </p>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>What each scheme costs a transaction</h2>
            <p>Signature size plus fixed overhead, measured against the two transaction budgets Solana has.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="transaction-table">
            <thead>
              <tr>
                <th>Scheme</th>
                <th>Signature</th>
                <th>Public key</th>
                <th>Legacy (1,232 B)</th>
                <th>v1 (4,096 B)</th>
                <th>Verdict</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(SCHEMES) as SchemeId[]).map((id) => {
                const spec = SCHEMES[id];
                const math = footprint(id);
                return (
                  <tr key={id}>
                    <td>
                      <strong>{spec.name}</strong>
                      <div className="muted small">{spec.standard}</div>
                    </td>
                    <td>{spec.signatureBytes.toLocaleString()} B</td>
                    <td>{spec.publicKeyBytes.toLocaleString()} B</td>
                    <td>{math.legacy.fits ? `${math.legacy.headroom} B free` : `over by ${-math.legacy.headroom} B`}</td>
                    <td>{math.v1.fits ? `${math.v1.headroom} B free` : `over by ${-math.v1.headroom} B`}</td>
                    <td>
                      <Badge tone={math.verdict === "fits-legacy" ? "green" : math.verdict === "v1-only" ? "amber" : "amber"}>
                        {math.verdict === "fits-legacy" ? "fits today" : math.verdict === "v1-only" ? "v1 only" : "too large"}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="form-note">
          <Info size={14} /> Numbers imported from the same modules bobquantum ships: signature sizes from the NIST
          standards, budgets from the runtime (1,232 B) and SIMD-0296 (4,096 B), overhead a pessimistic 256 B.
        </p>
      </section>
    </>
  );
}
