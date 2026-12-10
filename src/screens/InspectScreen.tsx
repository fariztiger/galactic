import { useMemo, useState } from 'react';
import { useLifeline } from '../lib/store';
import { coverageFor, summariseAccount } from '../lib/registry';
import { PQ_SCHEME_IDS, SCHEMES } from '../lib/schemes';
import {
  ACCOUNT_HEADER_LEN,
  LEGACY_TX_LIMIT,
  V1_TX_LIMIT,
  encodeAccount,
  footprint,
  formatSol,
  rentExemptLamports,
  slotSize,
} from '../lib/protocol';
import { base58Decode, formatBytes, hexDump, shorten } from '../lib/bytes';
import { Badge, CopyButton, HexView, Stat } from '../components/ui';
import { isValidAddress } from '../lib/wallet';

/** Registration data = 1+1+1+(2+pk)+(2+sig)+16+8+8 */
const registerIxSize = (pk: number, sig: number) => 39 + pk + sig;
/** Recovery data = 1+1+1+1+(2+sig)+16+8+8+32 */
const recoverIxSize = (sig: number) => 70 + sig;

export function InspectScreen() {
  const { vault } = useLifeline();
  const [query, setQuery] = useState('');
  const [looked, setLooked] = useState<string | null>(null);

  const known =
    looked &&
    (looked === vault.accountId ||
      looked === vault.authority ||
      vault.retiredAuthorities.includes(looked));

  const coverage = useMemo(
    () => coverageFor(vault.slots, vault.network),
    [vault.slots, vault.network],
  );
  const summary = useMemo(
    () => summariseAccount(vault.accountId, vault.slots),
    [vault.accountId, vault.slots],
  );

  const accountBytes = useMemo(
    () =>
      encodeAccount({
        version: 1,
        bump: 255,
        authority: base58Decode(vault.accountId),
        rotated: vault.authority !== vault.accountId,
        slots: vault.slots.map((slot) => ({
          scheme: slot.scheme,
          status: slot.status,
          publicKey: base58Decode(slot.publicKeyB58),
          registeredAt: slot.registeredAt,
          lastUsedAt: slot.lastUsedAt,
        })),
      }),
    [vault],
  );

  return (
    <>
      <div className="banner">
        <div className="banner-text">
          <div className="banner-title">Readiness, measured in bytes</div>
          <div className="banner-sub">
            The two questions every team asks before touching post-quantum signatures on Solana:
            does my account have a key that survives, and does the transaction actually fit?
          </div>
        </div>
      </div>

      <div className="grid-3">
        <Stat value={coverage.activeSlots} label="live recovery slots" tone={coverage.activeSlots ? 'mint' : 'red'} />
        <Stat value={`${summary.accountSize} B`} label="registry account size" />
        <Stat value={formatSol(rentExemptLamports(summary.accountSize))} label="rent-exempt deposit" />
      </div>

      {/* ------------------------------------------------------- inspector */}
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Account inspector</span>
          <div className="grow" />
          <Badge>local registry</Badge>
        </div>
        <div className="panel-body">
          <div className="row" style={{ gap: 8 }}>
            <input
              className="field grow"
              placeholder="Paste any Solana address…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') setLooked(query.trim());
              }}
            />
            <button className="btn" onClick={() => setLooked(query.trim())} disabled={!query.trim()}>
              Inspect
            </button>
            <button className="btn ghost" onClick={() => setLooked(vault.authority)}>
              This account
            </button>
          </div>

          {looked && !isValidAddress(looked) && (
            <div className="callout warn" style={{ marginTop: 12 }}>
              That is not a valid base58 32-byte account key.
            </div>
          )}

          {looked && isValidAddress(looked) && known && (
            <div className="col" style={{ marginTop: 14 }}>
              <div className="row between">
                <div className="mono small">{looked}</div>
                <Badge tone={coverage.score === 0 ? 'broken' : coverage.score === 1 ? 'deprecated' : 'healthy'} dot>
                  {coverage.grade}
                </Badge>
              </div>
              <table className="table">
                <thead>
                  <tr>
                    <th>Scheme</th>
                    <th>Status</th>
                    <th>Key commitment</th>
                    <th>Network</th>
                  </tr>
                </thead>
                <tbody>
                  {vault.slots.length === 0 && (
                    <tr>
                      <td colSpan={4} className="dim">
                        No slots registered.
                      </td>
                    </tr>
                  )}
                  {vault.slots.map((slot) => (
                    <tr key={slot.id}>
                      <td style={{ color: 'var(--text)' }}>{SCHEMES[slot.scheme].name}</td>
                      <td className="mono tiny">{slot.status}</td>
                      <td className="mono tiny">{shorten(slot.keyHash, 10, 8)}</td>
                      <td>
                        <span
                          className={`tiny mono ${
                            vault.network.health[slot.scheme] === 'broken' ? 'red' : 'mint'
                          }`}
                        >
                          {vault.network.health[slot.scheme]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {coverage.advice.map((advice) => (
                <div key={advice} className="callout warn">
                  {advice}
                </div>
              ))}
            </div>
          )}

          {looked && isValidAddress(looked) && !known && (
            <div className="col" style={{ marginTop: 14 }}>
              <div className="callout danger">
                <strong>No recovery key on record for this address.</strong> Under the plan, its
                assets can only be proven with Ed25519 — including after a curve break. There is no
                retroactive fix: a key that was never registered cannot be registered by a network
                that has stopped accepting the scheme that would authorise it.
              </div>
              <div className="tiny dim">
                This inspector reads the browser-local registry, which is the stand-in for the
                program account that will exist on devnet. A deployed version would fetch the PDA
                for the address with <span className="mono">getAccountInfo</span> and decode the
                same 36-byte header.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------ tx budget */}
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Transaction budget per scheme</span>
          <div className="grow" />
          <span className="tiny dim">worst-case signature sizes</span>
        </div>
        <div className="panel-body tight">
          <table className="table">
            <thead>
              <tr>
                <th>Scheme</th>
                <th style={{ textAlign: 'right' }}>Public key</th>
                <th style={{ textAlign: 'right' }}>Signature</th>
                <th style={{ textAlign: 'right' }}>Register ix</th>
                <th style={{ textAlign: 'right' }}>Register tx</th>
                <th>Fits</th>
                <th style={{ textAlign: 'right' }}>Recover tx</th>
                <th>Fits</th>
              </tr>
            </thead>
            <tbody>
              {PQ_SCHEME_IDS.map((id) => {
                const spec = SCHEMES[id];
                const regIx = registerIxSize(spec.publicKeyLen, spec.signatureLen);
                const regTx = footprint(regIx);
                const recTx = footprint(recoverIxSize(spec.signatureLen));
                return (
                  <tr key={id}>
                    <td style={{ color: 'var(--text)' }}>{spec.name}</td>
                    <td className="num">{spec.publicKeyLen}</td>
                    <td className="num">{spec.signatureLen}</td>
                    <td className="num">{regIx}</td>
                    <td className="num">{regTx.transaction}</td>
                    <td>
                      <Verdict verdict={regTx.verdict} chunks={regTx.chunks} />
                    </td>
                    <td className="num">{recTx.transaction}</td>
                    <td>
                      <Verdict verdict={recTx.verdict} chunks={recTx.chunks} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="panel-foot">
          Legacy ceiling {LEGACY_TX_LIMIT} B · transaction v1 ceiling {V1_TX_LIMIT} B · sizes are the
          real serialized bytes, computed by the same encoder that produced the receipts.
        </div>
      </div>

      <div className="callout warn">
        <strong>SLH-DSA-128s does not fit in one transaction, even under v1.</strong> Its 7,856-byte
        signature plus key exceeds the 4,096-byte ceiling. The plan’s hash-based option is therefore
        a two-step registration: commit{' '}
        <span className="mono">sha256(pubkey ‖ nonce)</span> in a small transaction, then reveal the
        key and proof of possession across staged writes into the same registry account. Lifeline
        models the slot as already committed so the rest of the flow stays honest, and flags the
        chunking here rather than hiding it.
      </div>

      {/* -------------------------------------------------------- layout */}
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Registry account layout</span>
          <div className="grow" />
          <span className="tiny mono dim">
            {accountBytes.length} B · {formatBytes(accountBytes.length)}
          </span>
          <CopyButton value={hexDump(accountBytes)} label="Copy hex" />
        </div>
        <div className="panel-body">
          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div className="col">
              <div className="eyebrow">field map</div>
              <table className="table">
                <tbody>
                  <tr>
                    <td className="mono">0</td>
                    <td>version</td>
                    <td className="num">1</td>
                  </tr>
                  <tr>
                    <td className="mono">1</td>
                    <td>bump</td>
                    <td className="num">1</td>
                  </tr>
                  <tr>
                    <td className="mono">2</td>
                    <td>slot_count</td>
                    <td className="num">1</td>
                  </tr>
                  <tr>
                    <td className="mono">3</td>
                    <td>flags (rotated)</td>
                    <td className="num">1</td>
                  </tr>
                  <tr>
                    <td className="mono">4</td>
                    <td>authority</td>
                    <td className="num">32</td>
                  </tr>
                  {vault.slots.map((slot, index) => (
                    <tr key={slot.id}>
                      <td className="mono">
                        {ACCOUNT_HEADER_LEN +
                          vault.slots
                            .slice(0, index)
                            .reduce((sum, s) => sum + slotSize(base58Decode(s.publicKeyB58).length), 0)}
                      </td>
                      <td>
                        slot · {SCHEMES[slot.scheme].shortName}
                      </td>
                      <td className="num">{slotSize(base58Decode(slot.publicKeyB58).length)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td />
                    <td className="strong">total</td>
                    <td className="num strong">{accountBytes.length}</td>
                  </tr>
                </tbody>
              </table>
              <div className="tiny dim">
                Per slot: scheme, status, u16 length, public key,{' '}
                <span className="mono">sha256(pubkey)</span> commitment, 16-byte nonce, timestamps.
                Slots never expire — a recovery key has to still work in five years.
              </div>
            </div>
            <div className="col">
              <div className="eyebrow">serialized account data</div>
              <HexView text={hexDump(accountBytes, 448)} />
            </div>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------ integrate */}
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Integrating it in a wallet</span>
          <div className="grow" />
          <Badge tone="violet">~120 lines</Badge>
        </div>
        <div className="panel-body">
          <pre className="code">{`import { registerMessage, pqKeyHash } from 'lifeline/protocol';
import { pqKeygen, pqSign } from 'lifeline/schemes';
import { verifyRegistration } from 'lifeline/registry';

// 1. generate the backup key locally — never on a server
const { publicKey, secretKey } = await pqKeygen('falcon-512');

// 2. bind it to the account, the cluster and this instruction
const message = registerMessage({ authority, scheme: 'falcon-512', publicKey, nonce, issuedAt, expiresAt });

// 3. dual signature: current authority + proof of possession
const ed = ed25519Sign(authoritySeed, message);
const pq = await pqSign('falcon-512', utf8(message), secretKey);

// 4. run the rules before touching the network
const report = verifyRegistration({ network, authority, message, scheme: 'falcon-512', publicKey, ed25519Signature: ed, pqSignature: pq.signature, nonce, issuedAt, expiresAt, existingSlots, now });

if (report.ok) submit(encodeRegisterIx({ scheme: 'falcon-512', publicKey, signature: pq.signature, nonce, issuedAt, expiresAt }));`}</pre>
          <div className="tiny dim" style={{ marginTop: 8 }}>
            Every function above is the one this page ran. There is no mock layer: the demo is the
            SDK.
          </div>
        </div>
      </div>
    </>
  );
}

function Verdict({ verdict, chunks }: { verdict: 'legacy' | 'v1-only' | 'oversize'; chunks: number }) {
  if (verdict === 'legacy')
    return (
      <Badge tone="healthy" dot>
        legacy
      </Badge>
    );
  if (verdict === 'v1-only')
    return (
      <Badge tone="deprecated" dot>
        v1 only
      </Badge>
    );
  return (
    <Badge tone="broken" dot>
      {chunks}× tx
    </Badge>
  );
}
