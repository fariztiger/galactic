import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Check } from '../lib/registry';
import type { Footprint } from '../lib/protocol';
import { LEGACY_TX_LIMIT, V1_TX_LIMIT } from '../lib/protocol';
import { formatBytes } from '../lib/bytes';

/* ------------------------------------------------------------------ copy */

export function CopyButton({
  value,
  label = 'Copy',
  className = 'icon-btn',
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement('textarea');
      el.value = value;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setDone(true);
    timer.current = window.setTimeout(() => setDone(false), 1400);
  }

  return (
    <button
      type="button"
      className={`${className} ${done ? 'copied' : ''}`}
      onClick={copy}
      title={label}
      aria-label={label}
    >
      {className === 'icon-btn' ? (
        done ? (
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <path d="M3 8.5l3.2 3.2L13 4.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" stroke="currentColor" strokeWidth="1.3" />
            <path d="M10.5 3.2H4.1a1.4 1.4 0 00-1.4 1.4v6.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        )
      ) : done ? (
        'Copied'
      ) : (
        label
      )}
    </button>
  );
}

/* ----------------------------------------------------------------- badge */

export function Badge({
  children,
  tone = 'neutral',
  dot = false,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'healthy' | 'deprecated' | 'broken' | 'violet';
  dot?: boolean;
}) {
  return (
    <span className={`badge ${tone}`}>
      {dot && <i className={`dot ${tone === 'broken' ? 'pulse' : ''}`} />}
      {children}
    </span>
  );
}

export function HealthBadge({ health }: { health: 'healthy' | 'deprecated' | 'broken' }) {
  const label =
    health === 'healthy' ? 'accepted' : health === 'deprecated' ? 'deprecated' : 'withdrawn';
  return (
    <Badge tone={health} dot>
      {label}
    </Badge>
  );
}

/* -------------------------------------------------------------- checklist */

export function CheckList({ checks }: { checks: Check[] }) {
  return (
    <div className="checks">
      {checks.map((check) => (
        <div
          key={check.id}
          className={`check ${check.bypassed ? 'skip' : check.ok ? 'pass' : 'fail'} ${
            !check.ok && check.severity === 'advisory' ? 'skip' : ''
          }`}
        >
          <span className="check-mark">{check.bypassed ? '–' : check.ok ? '✓' : '✕'}</span>
          <div>
            <div className="check-label">
              {check.label}
              {check.severity === 'advisory' && <Badge>advisory</Badge>}
            </div>
            <div className="check-detail">{check.detail}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------- footprint */

export function FootprintBar({ footprint }: { footprint: Footprint }) {
  const scaleMax = Math.max(V1_TX_LIMIT * 1.25, footprint.transaction * 1.05);
  const pct = (n: number) => `${Math.min(100, (n / scaleMax) * 100)}%`;
  const tone =
    footprint.verdict === 'legacy' ? '' : footprint.verdict === 'v1-only' ? 'warn' : 'danger';

  const verdictText =
    footprint.verdict === 'legacy'
      ? `Fits a legacy transaction — ${footprint.headroom} B spare`
      : footprint.verdict === 'v1-only'
        ? `Needs transaction v1 — ${footprint.headroom} B spare of 4,096 B`
        : `Exceeds even v1 — ${footprint.overflow} B over, needs ${footprint.chunks} transactions`;

  return (
    <div className="fp-wrap">
      <div className="fp-track">
        <div className={`fp-fill ${tone}`} style={{ width: pct(footprint.transaction) }} />
        <div className="fp-marker" style={{ left: pct(LEGACY_TX_LIMIT) }}>
          <span style={{ left: 4 }}>1,232 legacy</span>
        </div>
        <div className="fp-marker" style={{ left: pct(V1_TX_LIMIT) }}>
          <span style={{ right: 4, transform: 'translateY(-50%)' }}>4,096 v1</span>
        </div>
      </div>
      <div className="fp-legend">
        <span>
          {formatBytes(footprint.transaction)} transaction ·{' '}
          {formatBytes(footprint.instructionData)} instruction data
        </span>
        <span
          className={
            footprint.verdict === 'legacy' ? 'mint' : footprint.verdict === 'v1-only' ? 'amber' : 'red'
          }
        >
          {verdictText}
        </span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- hexdump */

export function HexView({ text }: { text: string }) {
  return <pre className="hex">{text}</pre>;
}

/* ------------------------------------------------------------------ stats */

export function Stat({
  value,
  label,
  tone,
}: {
  value: ReactNode;
  label: ReactNode;
  tone?: 'mint' | 'red' | 'amber' | 'violet';
}) {
  return (
    <div className="stat-block">
      <div className={`stat-num ${tone ?? ''}`}>{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ seed */

export function SeedPhrase({ phrase, masked = true }: { phrase: string; masked?: boolean }) {
  const [revealed, setRevealed] = useState(!masked);
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className={`seed-phrase ${revealed ? 'revealed' : ''}`}>{phrase}</div>
      <div className="row between">
        <button type="button" className="btn tiny-btn ghost" onClick={() => setRevealed((v) => !v)}>
          {revealed ? 'Hide phrase' : 'Reveal phrase'}
        </button>
        {revealed && <CopyButton value={phrase} label="Copy phrase" className="btn tiny-btn ghost" />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ tabs */

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  tone,
}: {
  value: T;
  options: { value: T; label: string; className?: string }[];
  onChange: (v: T) => void;
  tone?: boolean;
}) {
  return (
    <div className="seg">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`${value === option.value ? 'on' : ''} ${tone ? option.className ?? '' : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
