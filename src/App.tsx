import { useState } from 'react';
import { LifelineProvider, useLifeline } from './lib/store';
import { WalletCard } from './components/WalletCard';
import { EventLog } from './components/EventLog';
import { VaultScreen } from './screens/VaultScreen';
import { DrillScreen } from './screens/DrillScreen';
import { InspectScreen } from './screens/InspectScreen';
import { SpecScreen } from './screens/SpecScreen';
import { Badge } from './components/ui';

type Tab = 'vault' | 'drill' | 'inspect' | 'spec';

const TABS: { id: Tab; label: string }[] = [
  { id: 'vault', label: 'Vault' },
  { id: 'drill', label: 'Curve-break drill' },
  { id: 'inspect', label: 'Readiness' },
  { id: 'spec', label: 'Spec' },
];

export default function App() {
  return (
    <LifelineProvider>
      <Shell />
    </LifelineProvider>
  );
}

function Shell() {
  const [tab, setTab] = useState<Tab>('vault');
  const { vault } = useLifeline();

  const health = Object.values(vault.network.health);
  const accepted = health.filter((value) => value !== 'broken').length;
  const withdrawn = health.filter((value) => value === 'broken').length;
  const edBroken = vault.network.health.ed25519 === 'broken';
  const liveSlots = vault.slots.filter((slot) => slot.status === 'active').length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M12 2.6l7.4 4.3v8.6L12 19.8 4.6 15.5V6.9L12 2.6z"
                stroke="#5ef0b0"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="11.2" r="2.4" stroke="#9c8cff" strokeWidth="1.3" />
            </svg>
          </div>
          <div>
            <div className="brand-name">Lifeline</div>
            <div className="brand-sub">post-quantum recovery keys for Solana</div>
          </div>
        </div>

        <div className="topbar-spacer" />

        <div className="topbar-right">
          <Badge tone={edBroken ? 'broken' : 'healthy'} dot>
            {edBroken
              ? 'ed25519 withdrawn'
              : `${accepted}/${health.length} schemes accepted`}
          </Badge>
          {withdrawn > 0 && !edBroken && (
            <Badge tone="deprecated">{withdrawn} withdrawn</Badge>
          )}
          <Badge tone="violet">{vault.network.cluster}</Badge>
          <a
            className="btn tiny-btn ghost"
            href="https://github.com/fariztiger/galactic"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: 'none' }}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
              <path d="M8 0C3.58 0 0 3.64 0 8.13c0 3.59 2.29 6.63 5.47 7.7.4.08.55-.18.55-.39l-.01-1.36c-2.23.49-2.7-1.09-2.7-1.09-.36-.95-.89-1.2-.89-1.2-.73-.51.06-.5.06-.5.8.06 1.23.84 1.23.84.72 1.25 1.88.89 2.34.68.07-.53.28-.89.51-1.1-1.78-.2-3.64-.9-3.64-4.02 0-.89.31-1.62.82-2.19-.08-.2-.36-1.03.08-2.15 0 0 .67-.22 2.2.83.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.05 2.2-.83 2.2-.83.44 1.12.16 1.95.08 2.15.51.57.82 1.3.82 2.19 0 3.13-1.86 3.82-3.65 4.02.29.25.54.75.54 1.51l-.01 2.24c0 .21.15.47.55.39A8.13 8.13 0 0016 8.13C16 3.64 12.42 0 8 0z" />
            </svg>
            Source
          </a>
        </div>
      </header>

      <div className="shell">
        <aside className="sidebar">
          <WalletCard />
          <EventLog />
        </aside>

        <main className="main">
          <div className="tabs">
            {TABS.map((item) => (
              <button
                key={item.id}
                className={`tab ${tab === item.id ? 'on' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
                {item.id === 'vault' && (
                  <span className="tab-count">
                    {liveSlots}/{vault.slots.length}
                  </span>
                )}
                {item.id === 'drill' && edBroken && (
                  <span className="tab-count" style={{ color: 'var(--red)' }}>
                    live
                  </span>
                )}
              </button>
            ))}
          </div>

          {tab === 'vault' && <VaultScreen onDrill={() => setTab('drill')} />}
          {tab === 'drill' && <DrillScreen onVault={() => setTab('vault')} />}
          {tab === 'inspect' && <InspectScreen />}
          {tab === 'spec' && <SpecScreen />}
        </main>
      </div>

      <footer className="footer">
        <span>
          Built for the <strong style={{ color: 'var(--muted)' }}>Solana post-quantum hackathon</strong>
        </span>
        <span className="mono">keys never leave this tab</span>
        <span className="mono">noble-post-quantum · MIT</span>
        <span className="grow" />
        <span>devnet rehearsal · not audited · do not secure real funds with these keys</span>
      </footer>
    </div>
  );
}
