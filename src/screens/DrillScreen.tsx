import { useMemo, useState } from 'react';
import { useLifeline, type RecoveryOutcome } from '../lib/store';
import { coverageFor, type Network } from '../lib/registry';
import { SCHEMES, type PqSchemeId, type SignSchemeId } from '../lib/schemes';
import { CheckList, Badge, Segmented, Stat, SeedPhrase } from '../components/ui';
import { shorten } from '../lib/bytes';
import { encodeRecoverIx, footprint } from '../lib/protocol';
import { fromBase64 } from '../lib/bytes';

const POLICY_ROWS: { id: SignSchemeId; label: string; sub: string }[] = [
  { id: 'ed25519', label: 'Ed25519', sub: 'classical · today’s authority' },
  { id: 'falcon-512', label: 'Falcon-512', sub: 'lattice · FN-DSA' },
  { id: 'ml-dsa-44', label: 'ML-DSA-44', sub: 'lattice · FIPS 204' },
  { id: 'slh-dsa-128s', label: 'SLH-DSA-128s', sub: 'hash-based · FIPS 205' },
];

export function DrillScreen({ onVault }: { onVault: () => void }) {
  const { vault, setHealth, recover, classicalTransferAttempt } = useLifeline();
  const [transfer, setTransfer] = useState<{ ok: boolean; detail: string; message: string } | null>(
    null,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<RecoveryOutcome | null>(null);

  const coverage = useMemo(
    () => coverageFor(vault.slots, vault.network),
    [vault.slots, vault.network],
  );
  const emergency = vault.network.health.ed25519 === 'broken';

  const scenarios = useMemo(() => buildScenarios(vault.network, vault.slots), [vault.network, vault.slots]);

  const activeSlots = vault.slots.filter((slot) => slot.status === 'active');
  const targetSlot = activeSlots.find((slot) => slot.id === chosen) ?? activeSlots[0];

  async function run() {
    if (!targetSlot) return;
    setBusy(true);
    setOutcome(null);
    const result = await recover(
      targetSlot.id,
      emergency ? 'ed25519-withdrawn' : 'owner-initiated-drill',
    );
    setOutcome(result);
    setBusy(false);
    setChosen(null);
  }

  function restore() {
    (['ed25519', 'falcon-512', 'ml-dsa-44', 'slh-dsa-128s'] as SignSchemeId[]).forEach((id) =>
      setHealth(id, 'healthy'),
    );
    setTransfer(null);
    setOutcome(null);
  }

  return (
    <>
      <div className="banner">
        <div className="banner-text">
          <div className="banner-title">
            The drill: withdraw Ed25519, then get the account back
          </div>
          <div className="banner-sub">
            Nothing here is choreographed. Signing keys are real, signatures are real, and the
            verifier applies the same rules it applied during registration. Change the network’s
            accepted-signature list and watch which of your slots still has standing.
          </div>
        </div>
        <button className="btn ghost" onClick={restore}>
          Reset network
        </button>
      </div>

      <div className="grid-2">
        {/* ---------------------------------------------------- policy */}
        <div className="panel">
          <div className="panel-head">
            <span className="panel-title">Network signature policy</span>
            <div className="grow" />
            <Badge tone={emergency ? 'broken' : 'healthy'} dot>
              {emergency ? 'curve broken' : 'all accepted'}
            </Badge>
          </div>
          <div className="panel-body">
            {POLICY_ROWS.map((row) => (
              <div key={row.id} className="net-row">
                <div>
                  <div className="net-name">{row.label}</div>
                  <div className="net-sub">{row.sub}</div>
                </div>
                <Segmented
                  value={vault.network.health[row.id]}
                  onChange={(value) => setHealth(row.id, value)}
                  options={[
                    { value: 'healthy', label: 'ok', className: 'healthy' },
                    { value: 'deprecated', label: 'dep', className: 'deprecated' },
                    { value: 'broken', label: 'out', className: 'broken' },
                  ]}
                />
              </div>
            ))}
            <div className="tiny dim" style={{ marginTop: 10, lineHeight: 1.55 }}>
              In a real withdrawal this list is protocol-level: the runtime stops accepting the
              scheme for authority proofs. Your keys are unchanged — their signatures simply stop
              counting.
            </div>
          </div>
        </div>

        {/* ------------------------------------------------- resilience */}
        <div className="panel">
          <div className="panel-head">
            <span className="panel-title">If this breaks, what survives</span>
            <div className="grow" />
            <span className="tiny dim">pre-computed from live slots</span>
          </div>
          <div className="panel-body">
            <table className="table">
              <thead>
                <tr>
                  <th>Assumption lost</th>
                  <th style={{ textAlign: 'right' }}>Slots left</th>
                  <th>Account</th>
                </tr>
              </thead>
              <tbody>
                {scenarios.map((row) => (
                  <tr key={row.key}>
                    <td style={{ color: 'var(--text)' }}>{row.label}</td>
                    <td className="num">{row.surviving}</td>
                    <td>
                      <span className={`tiny mono ${row.surviving > 0 ? 'mint' : 'red'}`}>
                        {row.surviving > 0 ? 'recoverable' : 'unrecoverable'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="tiny dim" style={{ marginTop: 10, lineHeight: 1.55 }}>
              Falcon and ML-DSA are both lattice schemes, so a lattice break takes both. Only the
              hash-based row keeps a key in that world — which is why the coverage score wants two
              families, not two names.
            </div>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------- runbook */}
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Runbook</span>
          <div className="grow" />
          <Badge tone={emergency ? 'broken' : 'neutral'}>
            {emergency ? 'emergency authority' : 'guarded authority'}
          </Badge>
        </div>
        <div className="panel-body">
          <div className="steps">
            {/* act 1 */}
            <div className={`step ${coverage.activeSlots > 0 ? 'done' : 'blocked'}`}>
              <div className="step-index">{coverage.activeSlots > 0 ? '✓' : '1'}</div>
              <div className="step-body">
                <div className="step-title">
                  Before the break: a key is already on chain
                  {coverage.activeSlots > 0 ? (
                    <Badge tone="healthy" dot>
                      {`${coverage.activeSlots} live ${coverage.activeSlots === 1 ? 'slot' : 'slots'}`}
                    </Badge>
                  ) : (
                    <Badge tone="broken" dot>
                      no slots
                    </Badge>
                  )}
                </div>
                <div className="step-text">
                  {coverage.activeSlots > 0
                    ? `Registered schemes: ${coverage.liveAssumptions.join(' + ')}. This is the part that cannot be done after the break — an unregistered account has nothing to present.`
                    : 'Nothing is registered, so there is no recovery path to demonstrate. Arm a slot first.'}
                </div>
                {coverage.activeSlots === 0 && (
                  <button className="btn tiny-btn" onClick={onVault}>
                    Go arm a slot
                  </button>
                )}
              </div>
            </div>

            {/* act 2 */}
            <div
              className={`step ${
                transfer ? (transfer.ok ? 'done' : 'blocked') : emergency ? 'active' : ''
              }`}
            >
              <div className="step-index">2</div>
              <div className="step-body">
                <div className="step-title">
                  The break: classical signing stops counting
                  {emergency && <Badge tone="broken" dot>ed25519 withdrawn</Badge>}
                </div>
                <div className="step-text">
                  Submit an ordinary transfer to see the difference between a valid signature and a
                  signature that means anything.
                </div>
                <div className="row">
                  <button
                    className="btn tiny-btn"
                    onClick={() => setTransfer(classicalTransferAttempt())}
                  >
                    Submit 1.25 SOL transfer
                  </button>
                  {!emergency && (
                    <button className="btn tiny-btn danger" onClick={() => setHealth('ed25519', 'broken')}>
                      Withdraw Ed25519
                    </button>
                  )}
                </div>
                {transfer && (
                  <div className={`callout ${transfer.ok ? 'warn' : 'danger'}`}>
                    <strong>{transfer.ok ? 'Accepted' : 'Rejected'}.</strong> {transfer.detail}
                    <pre className="code" style={{ marginTop: 8 }}>{transfer.message}</pre>
                  </div>
                )}
              </div>
            </div>

            {/* act 3 */}
            <div className={`step ${outcome?.committed ? 'done' : ''}`}>
              <div className="step-index">3</div>
              <div className="step-body">
                <div className="step-title">
                  Recovery: prove the account with a key that still stands
                </div>
                <div className="step-text">
                  {emergency
                    ? 'Emergency mode: the verifier drops the classical-signature requirement, because a signature under a withdrawn scheme is not evidence of anything. The PQ signature becomes the sole proof of ownership.'
                    : 'Guarded mode: both the classical authority and the PQ key must sign. Someone holding only the PQ secret still cannot move the account.'}
                </div>

                {activeSlots.length === 0 ? (
                  <div className="callout warn">
                    No active slots. {vault.slots.length > 0
                      ? 'Every registered key has already been consumed — re-arm under the current authority to continue.'
                      : 'Arm a slot first.'}
                  </div>
                ) : (
                  <>
                    <div className="row">
                      {activeSlots.map((slot) => {
                        const health = vault.network.health[slot.scheme];
                        const isTarget = targetSlot?.id === slot.id;
                        return (
                          <button
                            key={slot.id}
                            className={`btn tiny-btn ${isTarget ? 'primary' : ''}`}
                            onClick={() => setChosen(slot.id)}
                            style={health === 'broken' ? { borderColor: '#5c2029', color: '#ff8f9c' } : undefined}
                          >
                            {SCHEMES[slot.scheme].shortName}
                            <span className="tiny mono dim">· {health}</span>
                          </button>
                        );
                      })}
                    </div>

                    {targetSlot && (
                      <>
                        <div className="slot-meta">
                          <span>slot key {shorten(targetSlot.keyHash, 8, 6)}</span>
                          <span>
                            recover ix{' '}
                            {encodeRecoverIx({
                              scheme: targetSlot.scheme,
                              slotIndex: vault.slots.indexOf(targetSlot),
                              signature: fromBase64(targetSlot.receipt.pqSignatureB64),
                              nonce: '00000000000000000000000000000000',
                              issuedAt: 0,
                              expiresAt: 0,
                              newAuthority: new Uint8Array(32),
                            }).length}{' '}
                            B
                          </span>
                          <span>
                            tx{' '}
                            {footprint(
                              encodeRecoverIx({
                                scheme: targetSlot.scheme,
                                slotIndex: vault.slots.indexOf(targetSlot),
                                signature: fromBase64(targetSlot.receipt.pqSignatureB64),
                                nonce: '00000000000000000000000000000000',
                                issuedAt: 0,
                                expiresAt: 0,
                                newAuthority: new Uint8Array(32),
                              }).length,
                            ).transaction}{' '}
                            B
                          </span>
                        </div>
                        <div className="row">
                          <button className="btn primary" onClick={run} disabled={busy}>
                            {busy ? <span className="spinner" /> : null}
                            {busy ? 'Signing & submitting…' : 'Run recovery'}
                          </button>
                          <span className="tiny dim">
                            destination authority is freshly generated and shown to you after
                          </span>
                        </div>
                      </>
                    )}
                  </>
                )}

                {outcome && (
                  <div className={`callout ${outcome.committed ? 'ok' : 'danger'}`}>
                    <strong>
                      {outcome.committed ? 'Authority recovered.' : 'Recovery rejected.'}
                    </strong>{' '}
                    {outcome.committed
                      ? `${shorten(outcome.record.from, 8, 6)} → ${outcome.record.to} via ${SCHEMES[outcome.record.scheme].name} in ${outcome.record.mode} mode. The slot is now consumed.`
                      : outcome.report.failed.join(' · ')}
                  </div>
                )}

                {outcome && <CheckList checks={outcome.report.checks} />}

                {outcome?.committed && outcome.newPhrase && (
                  <div className="col">
                    <div className="eyebrow">New authority seed phrase — write it down now</div>
                    <SeedPhrase phrase={outcome.newPhrase} masked={false} />
                    <div className="tiny dim" style={{ lineHeight: 1.55 }}>
                      The old authority is retired. The recovered account is now controlled by this
                      phrase, and the slot that rescued it is spent — one key, one rescue. Re-arm
                      under the new authority to be protected again.
                    </div>
                    <div className="row">
                      <button className="btn tiny-btn primary" onClick={onVault}>
                        Re-arm under new authority
                      </button>
                      <button
                        className="btn tiny-btn ghost"
                        onClick={() => setHealth('ed25519', 'healthy')}
                      >
                        Restore Ed25519 (simulation)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid-3">
        <Stat value={coverage.activeSlots} label="slots that can still sign" tone={coverage.activeSlots ? 'mint' : 'red'} />
        <Stat value={vault.retiredAuthorities.length} label="authorities retired" />
        <Stat value={vault.recoveries.length} label="recovery attempts" />
      </div>

      {vault.recoveries.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <span className="panel-title">Recovery history</span>
            <div className="grow" />
            <span className="tiny dim">stored locally, append-only</span>
          </div>
          <div className="panel-body tight">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Key</th>
                  <th>Mode</th>
                  <th style={{ textAlign: 'right' }}>tx</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {vault.recoveries.map((record) => (
                  <tr key={record.id}>
                    <td className="mono tiny">{new Date(record.at).toLocaleTimeString()}</td>
                    <td className="mono tiny">{shorten(record.from, 5, 4)}</td>
                    <td className="mono tiny">{shorten(record.to, 5, 4)}</td>
                    <td className="tiny">{SCHEMES[record.scheme].shortName}</td>
                    <td>
                      <Badge tone={record.mode === 'emergency' ? 'broken' : 'neutral'}>
                        {record.mode}
                      </Badge>
                    </td>
                    <td className="num">{record.transactionBytes}</td>
                    <td>
                      <span className={record.ok ? 'mint tiny mono' : 'red tiny mono'}>
                        {record.ok ? 'recovered' : 'refused'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

interface Scenario {
  key: string;
  label: string;
  surviving: number;
}

function buildScenarios(
  network: Network,
  slots: { scheme: PqSchemeId; status: string }[],
): Scenario[] {
  const withBroken = (ids: SignSchemeId[]): Network => ({
    ...network,
    health: {
      ...network.health,
      ...Object.fromEntries(ids.map((id) => [id, 'broken' as const])),
    },
  });

  const definitions: { key: string; label: string; ids: SignSchemeId[] }[] = [
    { key: 'ed25519', label: 'Ed25519 (classical)', ids: ['ed25519'] },
    { key: 'falcon', label: 'Falcon-512', ids: ['falcon-512'] },
    { key: 'mldsa', label: 'ML-DSA-44', ids: ['ml-dsa-44'] },
    { key: 'slh', label: 'SLH-DSA-128s', ids: ['slh-dsa-128s'] },
    {
      key: 'lattice',
      label: 'All lattice schemes',
      ids: ['falcon-512', 'ml-dsa-44'],
    },
    {
      key: 'everything',
      label: 'Ed25519 + every slot',
      ids: ['ed25519', 'falcon-512', 'ml-dsa-44', 'slh-dsa-128s'],
    },
  ];

  return definitions.map((definition) => ({
    key: definition.key,
    label: definition.label,
    surviving: coverageFor(
      slots.map((slot) => ({
        ...slot,
        publicKeyB58: '',
        keyHash: '',
        nonce: '',
        registeredAt: 0,
        lastUsedAt: 0,
        status: slot.status as 'active' | 'used' | 'retired',
      })),
      withBroken(definition.ids),
    ).activeSlots,
  }));
}
