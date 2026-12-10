import type { LucideIcon } from "lucide-react";
import { Activity, GraduationCap, ScanLine, TrendingUp } from "lucide-react";

export type AppKey = "predict" | "shield" | "signal" | "guild";

export interface SuiteApp {
  key: AppKey;
  /** Two-digit index shown in the switcher and card tags. */
  index: string;
  name: string;
  role: string;
  tagline: string;
  blurb: string;
  href: string;
  repo: string;
  icon: LucideIcon;
  accent: "gold" | "cyan";
  /** One metric that belongs to this app, for the card footer. */
  metric: { label: string; value: string };
}

export const BRAND = {
  name: "Sovereign",
  wordmark: "SOVEREIGN",
  domain: "sovereign.sol",
  tagline: "One key. Four apps. The whole Solana workflow, sovereign.",
  blurb:
    "Discovery, execution, compliance and custody in a single non-custodial suite. Live market feeds in, pm-AMM liquidity out — and your keys never leave your device.",
} as const;

export const APPS: SuiteApp[] = [
  {
    key: "predict",
    index: "01",
    name: "Predict",
    role: "Discovery → Execution",
    tagline: "A trading terminal for Solana markets, not a chart with a buy button.",
    blurb:
      "Live Pump.fun and Polymarket feeds land in one sheet, get enriched with holder and risk data, then route into pm-AMM binary markets with published LVR.",
    href: "https://github.com/fariztiger/sovereign-predict",
    repo: "fariztiger/sovereign-predict",
    icon: TrendingUp,
    accent: "gold",
    metric: { label: "24h routed", value: "$4.82M" },
  },
  {
    key: "shield",
    index: "02",
    name: "Shield",
    role: "Shielded settlement",
    tagline: "Privacy pools that can prove what they are not.",
    blurb:
      "Dual-tree association sets on the SVM: deposits stay unlinkable, withdrawals carry a membership proof, and every path is screened against the compliance root before it settles.",
    href: "https://github.com/fariztiger/sovereign-shield",
    repo: "fariztiger/sovereign-shield",
    icon: ScanLine,
    accent: "cyan",
    metric: { label: "Proof p95", value: "1.9s" },
  },
  {
    key: "signal",
    index: "03",
    name: "Signal",
    role: "Data & analytics",
    tagline: "The market-data desk that usually costs $2k a month.",
    blurb:
      "On-chain, derivatives and funding series collected on a schedule, normalised across nine networks, and exposed as the same primitives the other three apps read.",
    href: "https://github.com/fariztiger/crypto-market-data",
    repo: "fariztiger/crypto-market-data",
    icon: Activity,
    accent: "gold",
    metric: { label: "Series tracked", value: "1,284" },
  },
  {
    key: "guild",
    index: "04",
    name: "Guild",
    role: "Academy, governance, vault",
    tagline: "Learn the stack, then own a piece of it.",
    blurb:
      "Courses and challenges from the Blueshift curriculum, XP that unlocks fee tiers, and a staking vault whose governance weight is the only thing that moves the fee switch.",
    href: "https://github.com/fariztiger/blueshift-dashboard",
    repo: "fariztiger/blueshift-dashboard",
    icon: GraduationCap,
    accent: "gold",
    metric: { label: "Learners", value: "31,470" },
  },
];

export const appByKey = (key: AppKey): SuiteApp => {
  const app = APPS.find((entry) => entry.key === key);
  if (!app) throw new Error(`unknown app: ${key}`);
  return app;
};

export const TELEMETRY = [
  { label: "Total volume routed", value: 486.2, prefix: "$", suffix: "M", decimals: 1 },
  { label: "Contracts & markets scanned", value: 128431, prefix: "", suffix: "", decimals: 0 },
  { label: "Networks supported", value: 9, prefix: "", suffix: "", decimals: 0 },
] as const;

/** Binary markets for the Predict preview. Prices are implied probabilities. */
export const MARKETS = [
  {
    id: "sol-240",
    question: "SOL ≥ $240 on 31 Mar",
    venue: "pm-AMM",
    price: 0.62,
    liquidity: 128_000,
    volume: "$812k",
    closes: "81d",
    spark: [42, 44, 41, 47, 52, 50, 56, 58, 55, 61, 60, 62],
  },
  {
    id: "btc-150",
    question: "BTC ≥ $150k on 30 Jun",
    venue: "pm-AMM",
    price: 0.41,
    liquidity: 96_500,
    volume: "$604k",
    closes: "171d",
    spark: [38, 40, 39, 36, 38, 41, 40, 43, 42, 40, 41, 41],
  },
  {
    id: "fd-stake",
    question: "Firedancer ≥ 60% stake in Q3",
    venue: "pm-AMM",
    price: 0.28,
    liquidity: 54_200,
    volume: "$147k",
    closes: "203d",
    spark: [18, 19, 22, 21, 24, 23, 26, 25, 27, 26, 27, 28],
  },
  {
    id: "jup-240",
    question: "JUP ≥ $2.40 on 31 Dec",
    venue: "pm-AMM",
    price: 0.55,
    liquidity: 41_800,
    volume: "$98k",
    closes: "21d",
    spark: [48, 51, 49, 53, 50, 54, 56, 53, 55, 54, 56, 55],
  },
] as const;

export const SHIELD_CHECKS = [
  { label: "Association-set membership", detail: "depth 24 · dual-tree", ok: true },
  { label: "Compliance root screen", detail: "no sanctioned deposit in set", ok: true },
  { label: "Withdrawal nullifier unused", detail: "checked against 41,208 nullifiers", ok: true },
  { label: "Relayer policy", detail: "no mixer hops in last 3 edges", ok: true },
  { label: "Post-quantum recovery key", detail: "Falcon-512 slot armed", ok: true },
  { label: "Freshness", detail: "proof generated 42s ago", ok: true },
] as const;

export const SIGNAL_CHAINS = [
  { name: "Solana", ticker: "SOL", weight: 54, change: 4.2, color: "#10B981" },
  { name: "Ethereum", ticker: "ETH", weight: 21, change: 1.1, color: "#94A3B8" },
  { name: "Base", ticker: "BASE", weight: 12, change: -0.8, color: "#EAB308" },
  { name: "Hyperliquid", ticker: "HYPE", weight: 13, change: 6.4, color: "#F59E0B" },
] as const;

export const SIGNAL_SERIES = [
  18.2, 19.4, 18.9, 21.1, 20.4, 22.8, 24.1, 23.2, 25.6, 27.9, 26.4, 29.1, 31.2, 30.1,
  32.8, 34.4, 33.1, 35.9, 37.2, 36.4, 38.8, 41.2, 40.1, 42.6,
];

export const SIGNAL_FEEDS = [
  { pair: "SOL-PERP", venue: "Drift", funding: "+0.0142%", oi: "$412M", change: 3.8 },
  { pair: "JUP-PERP", venue: "Hyperliquid", funding: "+0.0091%", oi: "$41.2M", change: 6.4 },
  { pair: "PYTH-PERP", venue: "Drift", funding: "−0.0024%", oi: "$18.7M", change: -1.9 },
] as const;

export const GUILD_COURSES = [
  { title: "Anchor in anger", done: 8, total: 8 },
  { title: "pm-AMM mechanics", done: 11, total: 12 },
  { title: "Association sets", done: 7, total: 10 },
  { title: "Program security", done: 4, total: 9 },
] as const;

export const GUILD_PROPOSALS = [
  { id: "SIP-14", title: "Cut Shield proof fees 20%", for: 62, quorum: 71, status: "voting" },
  { id: "SIP-15", title: "Fund Signal oracle grants", for: 78, quorum: 64, status: "voting" },
  { id: "SIP-12", title: "Expand Guild seat cap", for: 41, quorum: 88, status: "queued" },
] as const;

export const TIERS = [
  { name: "Bronze", stake: "1k SOV", discount: "10%", weight: "1×", proofRebate: "—" },
  { name: "Silver", stake: "10k SOV", discount: "20%", weight: "1.4×", proofRebate: "10%" },
  { name: "Gold", stake: "50k SOV", discount: "35%", weight: "2×", proofRebate: "25%" },
  { name: "Obsidian", stake: "250k SOV", discount: "50%", weight: "3×", proofRebate: "40%" },
] as const;

export const SYNERGY_STEPS = [
  {
    id: "connect",
    step: "01",
    title: "Connect once",
    body: "One wallet, one session. Signal's watchlists seed your Predict sheet, Shield inherits the wallet's history for its association set, and Guild reads your on-chain XP. No second login, no copy-pasted addresses.",
    nodes: ["wallet", "signal", "predict"],
  },
  {
    id: "verify",
    step: "02",
    title: "Verify before signing",
    body: "Every transaction is simulated, decoded and scored before your wallet ever sees it: rug heuristics, association-set membership, and a post-quantum recovery key check on the account you are about to touch.",
    nodes: ["wallet", "shield", "signal"],
  },
  {
    id: "execute",
    step: "03",
    title: "Execute across chains",
    body: "Solana legs settle natively; bridged legs quote in the same sheet. The receipt returns to Signal as a position and to Guild as reputation, so the next trade starts better informed than this one.",
    nodes: ["predict", "shield", "guild"],
  },
] as const;

export const AUDIT_PARTNERS = ["Kestrel Labs", "Nullpoint", "Sable Audit"] as const;
