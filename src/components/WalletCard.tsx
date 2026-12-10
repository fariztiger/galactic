import { useMemo, useState } from 'react';
import { useLifeline } from '../lib/store';
import { coverageFor, summariseAccount } from '../lib/registry';
import { rentExemptLamports, formatSol, CLUSTER, PROGRAM_ID } from '../lib/protocol';
import { shorten } from '../lib/bytes';
import { Badge, CopyButton, SeedPhrase } from './ui';

export function WalletCard() {
  const { vault, reset } = useLifeline();
  const [showSeed, setShowSeed] = useState(false);

  const coverage = useMemo(
    () => coverageFor(vault.slots, vault.network),
    [vault.slots, vault.network],
  );
  const summary = useMemo(
    () => summariseAccount(vault.accountId, vault.slots),
    [vault.accountId, vault.slots],
  );
  const rent = rentExemptLamports(summary.accountSize);
  const rotated = vault.authority !== vault.accountId;

  function exportKeys() {
    const payload = {
      protocol: 'lifeline/v1',
      cluster: CLUSTER,
      program: PROGRAM_ID,
      accountId: vault.accountId,
      authority: vault.authority,
      retiredAuthorities: vault.retiredAuthorities,
      mnemonic: vault.mnemonic,
      slots: vault.slots.map((slot) => ({
        scheme: slot.scheme,
        status: slot.status,
        publicKey: slot.publicKeyB58,
        keyHash: slot.keyHash,
        secretKeyB64: slot.secretKeyB64,
        reference: slot.receipt.message,
      })),
      exportedAt: new Date().toISOString(),
      warning:
        'Contains live secret keys. Anyone holding this file can recover the account. Store offline.',
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifeline-${vault.accountId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function newAccount() {
    if (
      window.confirm(
        'Create a fresh account and seed phrase? The current keys stay in this browser but will no longer be shown here.',
      )
    ) {
      reset();
    }
  }

  const tone =
    coverage.score === 0 ? 'broken' : coverage.score === 1 ? 'deprecated' : 'healthy';

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="eyebrow">Secured account</span>
        <div className="grow" />
        <Badge tone={tone} dot>
          {coverage.score === 0 ? 'unprotected' : coverage.score === 1 ? 'fragile' : 'resilient'}
        </Badge>
      </div>

      <div className="panel-body">
        <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <div className="wallet-address grow">{vault.authority}</div>
          <CopyButton value={vault.authority} label="Copy address" />
        </div>

        {rotated && (
          <div className="tiny dim mono" style={{ marginTop: 6 }}>
            identity {shorten(vault.accountId, 8, 6)} · rotated after recovery
          </div>
        )}

        <div className="coverage">
          {[0, 1, 2].map((index) => {
            const slot = vault.slots[index];
            const broken = slot && vault.network.health[slot.scheme] === 'broken';
            const used = slot && slot.status !== 'active';
            return (
              <div
                key={index}
                className={`coverage-seg ${slot && !broken && !used ? 'on' : ''} ${
                  slot && broken ? 'broken' : ''
                }`}
                title={
                  slot
                    ? `${slot.scheme} · ${slot.status}`
                    : 'empty recovery slot'
                }
              />
            );
          })}
        </div>

        <div className="row between" style={{ marginBottom: 10 }}>
          <span className="small strong">{coverage.headline}</span>
          <span className="tiny mono dim">
            {coverage.activeSlots}/{vault.slots.length || 0} live
          </span>
        </div>

        <dl className="kv">
          <dt>Cluster</dt>
          <dd>{CLUSTER}</dd>
          <dt>Authority</dt>
          <dd>{vault.network.health.ed25519 === 'broken' ? 'ed25519 withdrawn' : 'ed25519'}</dd>
          <dt>Assumptions</dt>
          <dd>{coverage.liveAssumptions.length ? coverage.liveAssumptions.join(' + ') : 'none'}</dd>
          <dt>Registry acct</dt>
          <dd>
            {summary.accountSize} B · {formatSol(rent)}
          </dd>
        </dl>

        {coverage.advice.length > 0 && (
          <div className={`callout ${tone === 'broken' ? 'danger' : 'warn'}`} style={{ marginTop: 12 }}>
            {coverage.advice[0]}
          </div>
        )}
      </div>

      <div className="panel-foot">
        <div className="row between" style={{ marginBottom: showSeed ? 10 : 0 }}>
          <button className="btn tiny-btn ghost" onClick={() => setShowSeed((v) => !v)}>
            {showSeed ? 'Hide seed phrase' : 'Seed phrase'}
          </button>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn tiny-btn ghost" onClick={exportKeys}>
              Export keys
            </button>
            <button className="btn tiny-btn ghost" onClick={newAccount}>
              New
            </button>
          </div>
        </div>
        {showSeed && (
          <div style={{ marginTop: 8 }}>
            <SeedPhrase phrase={vault.mnemonic} />
            <div className="tiny dim" style={{ marginTop: 8, lineHeight: 1.5 }}>
              m/44&apos;/501&apos;/0&apos;/0&apos; — the same phrase gives the same address in
              Phantom or Solflare. Generated in this tab; never transmitted.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
