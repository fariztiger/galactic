# Sovereign — ecosystem landing page

A flagship landing page for a four-app Solana suite, built as a standalone Next.js project inside this repository. The four apps are not invented: they map onto real repositories under [`github.com/fariztiger`](https://github.com/fariztiger).

| App | Role in the page | Drawn from |
|---|---|---|
| **Predict** | flagship trade terminal — Pump.fun / Polymarket feeds, pm-AMM binary markets | [`sovereign-predict`](https://github.com/fariztiger/sovereign-predict) + [`pm-amm`](https://github.com/fariztiger/pm-amm) |
| **Shield** | privacy pools, association sets, compliance pre-flight | [`sovereign-shield`](https://github.com/fariztiger/sovereign-shield) |
| **Signal** | on-chain + derivatives market data, portfolio analytics | [`crypto-market-data`](https://github.com/fariztiger/crypto-market-data) |
| **Guild** | academy, governance, staking vault | [`blueshift-dashboard`](https://github.com/fariztiger/blueshift-dashboard) |

Post-quantum recovery keys (Falcon-512 slot, armed per account) connect the page to the `bobquantum` work in this repo — it appears in the Shield pre-flight checks and the session graph.

## Run

```bash
cd sovereign
npm install
npm run dev      # http://localhost:3000
npm run build && npm start
```

## Stack

- **Next.js 16** (App Router) + **React 19**, TypeScript strict
- **Tailwind CSS v4** with semantic tokens declared in `@theme` (`app/globals.css`)
- **Motion** (Framer Motion) for entrances, `layoutId` indicators and the pinned-scroll step state
- **lucide-react** for iconography; brand marks are inline SVG paths
- **Fontsource** variable fonts (Inter + JetBrains Mono) — self-hosted, no network at runtime

## Design system — "Dark Technical Obsidian"

| Token | Value | Used for |
|---|---|---|
| `--color-obsidian` | `#07080A` | canvas |
| `--color-surface` | `#0E1116` @ 80% | cards, nav, panels |
| `--color-gold` / `--color-amber` | `#EAB308` → `#F59E0B` | primary actions, active states |
| `--color-cyber` | `#10B981` | live status and verification only |
| `--color-ivory` / `--color-muted` / `--color-faint` | `#F8FAFC` / `#94A3B8` / `#64748B` | type hierarchy |
| `--ease-sig` | `cubic-bezier(0.16, 1, 0.3, 1)` | every entrance and transition |

Hairlines are `rgba(255,255,255,0.08)` and illuminate to `rgba(212,175,55,0.35)` on cursor proximity via a CSS-variable spotlight (`.spotlight`), so hover states cost no re-render.

## Structure

```
sovereign/
├── app/
│   ├── layout.tsx        fonts, metadata, ambient skyline
│   ├── page.tsx          section composition + stack strip
│   ├── globals.css       tokens, surfaces, spotlight, reduced-motion rules
│   └── icon.svg          brand mark
├── components/
│   ├── nav.tsx           sticky glass pill, scroll-spy, mobile sheet
│   ├── hero.tsx          headline, telemetry counters, app switcher
│   ├── previews.tsx      the four interactive app windows
│   ├── bento.tsx         asymmetric 7/5 grid with live mini-UIs
│   ├── synergy.tsx       sticky session graph + three scroll steps
│   ├── trust.tsx         non-custodial · audits · token utility
│   ├── footer.tsx        final CTA + four-column footer
│   └── ui.tsx            Logo, Button, SpotlightCard, Sparkline, Gauge, CountUp
└── lib/data.ts           all copy, markets, feeds, tiers, steps
```

## Interactions worth trying

1. **Switcher** — four tab pills above the preview stage; arrow keys move between them, and each preview is a working widget (drag the collateral slider, toggle YES/NO, re-run the Shield pre-flight, switch Signal ranges, vote on a Guild proposal).
2. **Bento cards** — the cursor spotlight follows the pointer; the Shield card accepts a pasted address, the Signal card's sparkline has hover tooltips, the Guild card's tier chips recompute the fee/weight/rebate row.
3. **Scroll-pinned architecture** — the left graph stays put while three narrative steps activate its nodes; the active step drives which connectors animate.
4. **Reduced motion** — `prefers-reduced-motion` disables loops, marquees, counters and scroll easing in both JS (`useReducedMotion`) and CSS.

## Honest note

This is a **demonstration landing page**. Volume counters, token price, audit-partner names and contract figures are illustrative; the audit partners are fictional; no contract is deployed and no audit has been performed. The repositories named above are real, and the product descriptions follow their READMEs (pm-AMM program, association-set construction, Blueshift curriculum, market-data collection).
