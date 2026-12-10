import { useState } from 'react';
import { SCHEMES, type PqSchemeId } from '../lib/schemes';
import type { StoredSlot } from '../lib/store';
import { shorten } from '../lib/bytes';
import { Badge, HealthBadge } from './ui';

export function SlotCard({
  scheme,
  slot,
  health,
  busy,
  onArm,
  onSelect,
  onRecheck,
  selected,
}: {
  scheme: PqSchemeId;
  slot?: StoredSlot;
  health: 'healthy' | 'deprecated' | 'broken';
  busy: boolean;
  onArm: () => void;
  onSelect: () => void;
  onRecheck: () => Promise<{ ok: boolean; ms: number } | null>;
  selected: boolean;
}) {
  const spec = SCHEMES[scheme];
  const [rechecking, setRechecking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; ms: number } | null>(null);

  const stricken = health === 'broken';
  const used = slot && slot.status !== 'active';

  async function recheck() {
    setRechecking(true);
    const outcome = await onRecheck();
    setResult(outcome);
    setRechecking(false);
  }

  return (
    <div
      className={`scheme-card ${slot && !used ? 'armed' : ''} ${stricken ? 'stricken' : ''} ${
        used ? 'used' : ''
      }`}
      style={selected ? { boxShadow: '0 0 0 1px rgba(94,240,176,0.35)' } : undefined}
    >
      <div className="scheme-head">
        <div>
          <div className="scheme-name">{spec.name}</div>
          <div className="scheme-std">
            {spec.nist.split(' (')[0]} · {spec.family}
          </div>
        </div>
        {slot ? (
          <Badge tone={used ? 'neutral' : 'healthy'} dot={!used}>
            {slot.status}
          </Badge>
        ) : (
          <HealthBadge health={health} />
        )}
      </div>

      <div className="size-row">
        <span className="size-pill">pk {spec.publicKeyLen} B</span>
        <span className="size-pill">
          sig {spec.variableSignature ? '≤' : ''}
          {spec.signatureLen} B
        </span>
        {slot && <span className="size-pill">{slot.signatureBytes} B actual</span>}
      </div>

      <div className="scheme-blurb">{spec.blurb}</div>

      {slot ? (
        <>
          <div className="slot-meta">
            <span>key {shorten(slot.keyHash, 6, 6)}</span>
            <span>keygen {slot.timings.keygenMs.toFixed(0)}ms</span>
            <span>sign {slot.timings.signMs.toFixed(0)}ms</span>
            {used && <span>consumed {new Date(slot.lastUsedAt * 1000).toLocaleDateString()}</span>}
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn tiny-btn ghost" onClick={onSelect}>
              {selected ? 'Receipt shown' : 'View receipt'}
            </button>
            <button className="btn tiny-btn ghost" onClick={recheck} disabled={rechecking}>
              {rechecking ? <span className="spinner" /> : null}
              {rechecking ? 'Verifying…' : 'Re-verify'}
            </button>
            {result && (
              <span className={`tiny mono ${result.ok ? 'mint' : 'red'}`}>
                {result.ok ? 'PoP valid' : 'PoP FAILED'} · {result.ms.toFixed(2)}ms
              </span>
            )}
          </div>
          {used && (
            <>
              <div className="tiny dim">
                This key already rescued the account and cannot be used again. Arming a new key for
                this scheme closes the gap it left behind.
              </div>
              <button
                className="btn wide primary"
                onClick={onArm}
                disabled={busy || stricken}
              >
                {busy ? <span className="spinner" /> : null}
                {stricken
                  ? 'Scheme withdrawn — cannot register'
                  : busy
                    ? 'Generating key, signing…'
                    : `Re-arm ${spec.shortName}`}
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <div className="scheme-risk">{spec.risk}</div>
          <button
            className={`btn wide ${stricken ? '' : 'primary'}`}
            onClick={onArm}
            disabled={busy || stricken}
          >
            {busy ? <span className="spinner" /> : null}
            {stricken
              ? 'Scheme withdrawn — cannot register'
              : busy
                ? 'Generating key, signing…'
                : `Arm ${spec.shortName} slot`}
          </button>
        </>
      )}
    </div>
  );
}
