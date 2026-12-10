import { useMemo, useState } from 'react';
import { useLifeline } from '../lib/store';
import { coverageFor, summariseAccount } from '../lib/registry';
import { PQ_SCHEME_IDS, SCHEMES, type PqSchemeId } from '../lib/schemes';
import { formatSol, rentExemptLamports } from '../lib/protocol';
import { SlotCard } from '../components/SlotCard';
import { ReceiptPanel } from '../components/ReceiptPanel';
import { Badge, Stat } from '../components/ui';

export function VaultScreen({ onDrill }: { onDrill: () => void }) {
  const { vault, register, recheck } = useLifeline();
  const [busy, setBusy] = useState<PqSchemeId | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const coverage = useMemo(
    () => coverageFor(vault.slots, vault.network),
    [vault.slots, vault.network],
  );
  const summary = useMemo(
    () => summariseAccount(vault.accountId, vault.slots),
    [vault.accountId, vault.slots],
  );

  const selected =
    vault.slots.find((slot) => slot.id === selectedId) ??
    vault.slots[vault.slots.length - 1];

  async function arm(scheme: PqSchemeId) {
    setBusy(scheme);
    setError(null);
    try {
      const outcome = await register(scheme);
      if (outcome.slot) setSelectedId(outcome.slot.id);
      else if (!outcome.report.ok) setError(outcome.report.failed.join(' · '));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'registration failed');
    } finally {
      setBusy(null);
    }
  }

  async function handleRecheck(slotId: string) {
    const started = performance.now();
    const report = await recheck(slotId);
    const pop = report?.checks.find((check) => check.id === 'pop');
    return { ok: Boolean(pop?.ok), ms: performance.now() - started };
  }

  const ed25519Broken = vault.network.health.ed25519 === 'broken';
  const live = coverage.activeSlots;

  return (
    <>
      {/* ---------------------------------------------------------- banner */}
      {live === 0 ? (
        <div className="banner alert">
          <div className="banner-text">
            <div className="banner-title red">
              This account has no post-quantum backup. If Ed25519 is withdrawn, it cannot be proven.
            </div>
            <div className="banner-sub">
              A public key is public. Anyone who can forge an Ed25519 signature for this address owns
              everything in it — permanently. Arming a slot writes a quantum-safe key to the account
              now, while signing still works.
            </div>
          </div>
          <button className="btn primary" onClick={() => arm('falcon-512')} disabled={busy !== null}>
            {busy === 'falcon-512' ? <span className="spinner" /> : null}
            Arm Falcon-512
          </button>
        </div>
      ) : coverage.score >= 2 ? (
        <div className="banner">
          <div className="banner-text">
            <div className="banner-title mint">
              {live} live slot{live === 1 ? '' : 's'} across {coverage.liveAssumptions.length}{' '}
              independent assumption{coverage.liveAssumptions.length === 1 ? '' : 's'}
            </div>
            <div className="banner-sub">
              {coverage.liveAssumptions.includes('hash')
                ? 'Lattice and hash-based coverage. A break in either family leaves a key that still works.'
                : 'All live slots are lattice-based. Falcon and ML-DSA fail together — adding SLH-DSA buys a genuinely independent assumption.'}
            </div>
          </div>
          {!coverage.liveAssumptions.includes('hash') && (
            <button className="btn" onClick={() => arm('slh-dsa-128s')} disabled={busy !== null}>
              {busy === 'slh-dsa-128s' ? <span className="spinner" /> : null}
              Add hash-based slot
            </button>
          )}
          <button className="btn ghost" onClick={onDrill}>
            Run curve-break drill
          </button>
        </div>
      ) : (
        <div className="banner">
          <div className="banner-text">
            <div className="banner-title amber">One scheme, one point of failure</div>
            <div className="banner-sub">
              {SCHEMES[vault.slots[0]?.scheme ?? 'falcon-512'].name} covers you against an Ed25519
              break only. Signature schemes have been withdrawn late before — SIKE and Rainbow both
              fell after years of study. A second, unrelated family is the difference between a
              backup and a single guess.
            </div>
          </div>
          <button className="btn primary" onClick={() => arm('slh-dsa-128s')} disabled={busy !== null}>
            {busy === 'slh-dsa-128s' ? <span className="spinner" /> : null}
            Add SLH-DSA
          </button>
        </div>
      )}

      {ed25519Broken && (
        <div className="banner alert">
          <div className="banner-text">
            <div className="banner-title red">Ed25519 is withdrawn in this simulation</div>
            <div className="banner-sub">
              Normal signing no longer has standing. The only route to this account is a surviving
              registered slot.
            </div>
          </div>
          <button className="btn danger" onClick={onDrill}>
            Go to recovery
          </button>
        </div>
      )}

      {/* ------------------------------------------------------------ stats */}
      <div className="grid-3">
        <Stat
          value={`${live} / ${vault.slots.length}`}
          label="live slots"
          tone={live === 0 ? 'red' : live >= 2 ? 'mint' : 'amber'}
        />
        <Stat
          value={coverage.liveAssumptions.length || '—'}
          label="independent assumptions"
          tone={coverage.liveAssumptions.length >= 2 ? 'mint' : undefined}
        />
        <Stat
          value={summary.accountSize ? `${summary.accountSize} B` : '0 B'}
          label={`registry account · ${formatSol(rentExemptLamports(summary.accountSize))}`}
        />
      </div>

      {error && <div className="callout danger">{error}</div>}

      {/* ----------------------------------------------------------- schemes */}
      <div className="section-title">
        <span className="eyebrow">Recovery slots</span>
        <span className="tiny dim">
          one key per scheme · {vault.slots.length} of 4 used
        </span>
      </div>

      <div className="scheme-grid">
        {PQ_SCHEME_IDS.map((scheme) => {
          const slot = vault.slots.find((candidate) => candidate.scheme === scheme);
          return (
            <SlotCard
              key={scheme}
              scheme={scheme}
              slot={slot}
              health={vault.network.health[scheme]}
              busy={busy === scheme}
              selected={selected?.id === slot?.id}
              onArm={() => arm(scheme)}
              onSelect={() => slot && setSelectedId(slot.id)}
              onRecheck={() => (slot ? handleRecheck(slot.id) : Promise.resolve(null))}
            />
          );
        })}
      </div>

      {selected && <ReceiptPanel slot={selected} onClose={() => setSelectedId(null)} />}

      {/* --------------------------------------------------------- explainer */}
      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">What arming a slot actually does</span>
          <div className="grow" />
          <Badge>guarded mode</Badge>
        </div>
        <div className="panel-body">
          <div className="grid-2">
            {[
              {
                n: '01',
                title: 'Key generated in this tab',
                body: 'The post-quantum keypair never leaves the browser. No server, no RPC, no upload — the primitive runs in WebAssembly-free JavaScript on your machine.',
              },
              {
                n: '02',
                title: 'Two signatures, one message',
                body: 'Ed25519 proves you control the account today. The PQ signature proves you hold the new key, so nobody can register a stranger’s public key into your account.',
              },
              {
                n: '03',
                title: 'The program checks ten rules',
                body: 'Domain separation, authority, scheme policy, proof of possession, key binding, freshness, duplication, capacity. Failing any required rule rejects the whole thing.',
              },
              {
                n: '04',
                title: 'A slot is written, not a new wallet',
                body: 'Your address does not change. What changes is that the account now has a second, quantum-safe way to be proven — one that survives a curve break.',
              },
            ].map((item) => (
              <div key={item.n} className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
                <span className="mono tiny dim" style={{ paddingTop: 2 }}>
                  {item.n}
                </span>
                <div>
                  <div className="small strong">{item.title}</div>
                  <div className="tiny dim" style={{ lineHeight: 1.55, marginTop: 2 }}>
                    {item.body}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
