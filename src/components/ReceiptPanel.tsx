import { useMemo, useState } from 'react';
import { encodeRegisterIx, footprint } from '../lib/protocol';
import { verifyRegistration } from '../lib/registry';
import { SCHEMES } from '../lib/schemes';
import { useLifeline, type StoredSlot } from '../lib/store';
import { bytesToHex, formatBytes, fromBase64, hexDump, shorten } from '../lib/bytes';
import { Badge, CheckList, CopyButton, FootprintBar, HexView } from './ui';

type Tab = 'message' | 'checks' | 'wire' | 'json';

export function ReceiptPanel({ slot, onClose }: { slot: StoredSlot; onClose?: () => void }) {
  const { vault } = useLifeline();
  const [tab, setTab] = useState<Tab>('checks');

  // Re-verify at display time rather than trusting a stored booleans blob.
  const report = useMemo(
    () =>
      verifyRegistration({
        network: vault.network,
        authority: slot.receipt.authority,
        message: slot.receipt.message,
        scheme: slot.scheme,
        publicKey: fromBase64(slot.publicKeyB64),
        ed25519Signature: fromBase64(slot.receipt.ed25519SignatureB64),
        pqSignature: fromBase64(slot.receipt.pqSignatureB64),
        nonce: slot.nonce,
        issuedAt: slot.registeredAt,
        expiresAt: slot.registeredAt + 600,
        existingSlots: vault.slots.filter((s) => s.id !== slot.id),
        now: slot.registeredAt + 1,
      }),
    [slot, vault.network, vault.slots],
  );

  const ix = useMemo(
    () =>
      encodeRegisterIx({
        scheme: slot.scheme,
        publicKey: fromBase64(slot.publicKeyB64),
        signature: fromBase64(slot.receipt.pqSignatureB64),
        nonce: slot.nonce,
        issuedAt: slot.registeredAt,
        expiresAt: slot.registeredAt + 600,
      }),
    [slot],
  );
  const fp = footprint(ix.length);

  const receiptJson = JSON.stringify(
    {
      protocol: 'lifeline/v1',
      instruction: 'RegisterSlot',
      cluster: vault.network.cluster,
      authority: slot.receipt.authority,
      scheme: slot.scheme,
      pk_hash: slot.keyHash,
      public_key_b58: slot.publicKeyB58,
      nonce: slot.nonce,
      signed_message: slot.receipt.message,
      ed25519_signature: slot.receipt.ed25519SignatureB64,
      pq_signature: slot.receipt.pqSignatureB64,
      sizes: {
        public_key: fromBase64(slot.publicKeyB64).length,
        signature: fromBase64(slot.receipt.pqSignatureB64).length,
        instruction_data: ix.length,
        transaction: fp.transaction,
        limit: fp.verdict === 'legacy' ? 1232 : 4096,
      },
      verdict: fp.verdict,
      at: new Date(slot.receipt.at).toISOString(),
    },
    null,
    2,
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: 'checks', label: `Rules (${report.checks.length})` },
    { id: 'message', label: 'Signed message' },
    { id: 'wire', label: 'Wire & size' },
    { id: 'json', label: 'Receipt JSON' },
  ];

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="eyebrow">Registration receipt</span>
        <Badge tone="violet">{SCHEMES[slot.scheme].name}</Badge>
        <Badge tone={report.ok ? 'healthy' : 'broken'} dot>
          {report.ok ? 'all rules pass' : `${report.failed.length} failing`}
        </Badge>
        <div className="grow" />
        {onClose && (
          <button className="btn tiny-btn ghost" onClick={onClose}>
            Close
          </button>
        )}
      </div>

      <div className="tabs" style={{ padding: '0 8px' }}>
        {tabs.map((item) => (
          <button
            key={item.id}
            className={`tab ${tab === item.id ? 'on' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="panel-body">
        {tab === 'checks' && (
          <div className="col">
            <div className="small muted">
              These are the rules the recovery-key program has to enforce, evaluated here against
              the signatures actually produced in this tab. Nothing is asserted; you are looking at
              the verifier output.
            </div>
            <CheckList checks={report.checks} />
          </div>
        )}

        {tab === 'message' && (
          <div className="col">
            <div className="row between">
              <span className="eyebrow">canonical bytes — signed verbatim by both keys</span>
              <CopyButton value={slot.receipt.message} label="Copy message" className="btn tiny-btn ghost" />
            </div>
            <pre className="code">{slot.receipt.message}</pre>
            <div className="grid-2" style={{ gap: 10 }}>
              <div className="stat-block">
                <div className="stat-label">Ed25519 signature · 64 B</div>
                <div className="mono tiny" style={{ marginTop: 4, wordBreak: 'break-all', color: 'var(--muted)' }}>
                  {shorten(bytesToHex(fromBase64(slot.receipt.ed25519SignatureB64)), 22, 10)}
                </div>
              </div>
              <div className="stat-block">
                <div className="stat-label">
                  {SCHEMES[slot.scheme].shortName} signature · {fromBase64(slot.receipt.pqSignatureB64).length} B
                </div>
                <div className="mono tiny" style={{ marginTop: 4, wordBreak: 'break-all', color: 'var(--muted)' }}>
                  {shorten(bytesToHex(fromBase64(slot.receipt.pqSignatureB64)), 22, 10)}
                </div>
              </div>
            </div>
            <div className="tiny dim">
              The message is plain text on purpose: a signature is worthless if the signer cannot
              read what they approve. Signing the UTF-8 bytes of this text is exactly what happens
              in the browser — no hashing step is hidden from you.
            </div>
          </div>
        )}

        {tab === 'wire' && (
          <div className="col">
            <FootprintBar footprint={fp} />
            <table className="table">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Type</th>
                  <th style={{ textAlign: 'right' }}>Bytes</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['version', 'u8', 1],
                  ['instruction', 'u8 (RegisterSlot = 0)', 1],
                  ['scheme', `u8 (${SCHEMES[slot.scheme].shortName})`, 1],
                  ['pk_len + public key', 'u16 + bytes', 2 + fromBase64(slot.publicKeyB64).length],
                  ['sig_len + proof of possession', 'u16 + bytes', 2 + fromBase64(slot.receipt.pqSignatureB64).length],
                  ['nonce', '16 bytes', 16],
                  ['issued_at', 'i64', 8],
                  ['expires_at', 'i64', 8],
                ].map(([field, type, bytes]) => (
                  <tr key={field as string}>
                    <td className="mono" style={{ color: 'var(--text)' }}>{field as string}</td>
                    <td className="mono tiny">{type as string}</td>
                    <td className="num">{bytes as number}</td>
                  </tr>
                ))}
                <tr>
                  <td className="mono strong">instruction data</td>
                  <td />
                  <td className="num strong">{ix.length}</td>
                </tr>
                <tr>
                  <td className="mono strong">transaction (1 sig, 3 keys, 1 blockhash)</td>
                  <td className="tiny">legacy wire format</td>
                  <td className="num strong">{fp.transaction}</td>
                </tr>
              </tbody>
            </table>
            <div className="eyebrow" style={{ marginTop: 4 }}>
              instruction bytes (first 128)
            </div>
            <HexView text={hexDump(ix.subarray(0, 128))} />
            <div className="tiny dim">
              Only the fee payer signs the transaction itself. The PQ signature rides in instruction
              data, so a registration — and later a recovery — can be submitted by any wallet,
              sponsor or relayer. That is what keeps recovery usable when normal signing is broken.
            </div>
          </div>
        )}

        {tab === 'json' && (
          <div className="col">
            <div className="row between">
              <span className="eyebrow">portable receipt</span>
              <CopyButton value={receiptJson} label="Copy JSON" className="btn tiny-btn ghost" />
            </div>
            <HexView text={receiptJson} />
            <div className="tiny dim">
              Anyone can re-run the {report.checks.length} rules against this JSON plus the public
              key. It is the artefact a wallet would attach to a support ticket, and the artefact a
              judge can check.
            </div>
          </div>
        )}
      </div>

      <div className="panel-foot">
        <span className="mono tiny">
          {formatBytes(ix.length)} ix · {formatBytes(fp.transaction)} tx · key{' '}
          {shorten(slot.keyHash, 8, 6)} · registered{' '}
          {new Date(slot.receipt.at).toLocaleTimeString()}
        </span>
      </div>
    </div>
  );
}
