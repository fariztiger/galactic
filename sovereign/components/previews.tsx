"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Gavel,
  Lock,
  ScanLine,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Vote,
  Wallet,
  Zap,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  GUILD_COURSES,
  GUILD_PROPOSALS,
  MARKETS,
  SHIELD_CHECKS,
  SIGNAL_CHAINS,
  SIGNAL_FEEDS,
  SIGNAL_SERIES,
} from "@/lib/data";
import { Gauge, Sparkline, cn } from "./ui";

const EASE = [0.16, 1, 0.3, 1] as const;

const usd = (value: number, decimals = 2) =>
  value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const pct = (value: number, decimals = 1) => `${(value * 100).toFixed(decimals)}%`;

/* -------------------------------------------------------------------------- */
/* Window chrome                                                               */
/* -------------------------------------------------------------------------- */

export function AppWindow({
  title,
  path,
  children,
  status,
  className,
}: {
  title: string;
  path: string;
  children: React.ReactNode;
  status?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "panel-solid inner-edge overflow-hidden rounded-[20px] shadow-[0_40px_120px_-60px_rgba(0,0,0,1)]",
        className,
      )}
    >
      <div className="flex items-center gap-3 border-b border-white/[0.06] bg-white/[0.015] px-4 py-2.5">
        <div className="flex gap-1.5" aria-hidden>
          <span className="h-2 w-2 rounded-full bg-white/15" />
          <span className="h-2 w-2 rounded-full bg-white/10" />
          <span className="h-2 w-2 rounded-full bg-white/10" />
        </div>
        <div className="flex min-w-0 items-center gap-2 font-mono text-[0.66rem] text-faint">
          <span className="truncate">{title}</span>
          <span className="hidden text-white/15 sm:inline">/</span>
          <span className="hidden truncate text-white/35 sm:inline">{path}</span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">{status}</div>
      </div>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full border border-white/10 bg-black/30 p-0.5",
        className,
      )}
      role="tablist"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            role="tab"
            aria-selected={active}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              "relative rounded-full transition-colors duration-300",
              size === "sm" ? "px-2.5 py-1 text-[0.66rem]" : "px-3 py-1.5 text-[0.72rem]",
              active ? "text-black" : "text-muted hover:text-ivory",
            )}
          >
            {active ? (
              <motion.span
                layoutId={`seg-${options.map((o) => o.value).join("-")}`}
                className="absolute inset-0 rounded-full bg-gradient-to-b from-gold to-amber"
                transition={{ duration: 0.35, ease: EASE }}
              />
            ) : null}
            <span className="relative font-mono tracking-wide">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 01 · Predict                                                                */
/* -------------------------------------------------------------------------- */

export function PredictPreview() {
  const [selected, setSelected] = useState(0);
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [amount, setAmount] = useState(500);
  const market = MARKETS[selected] ?? MARKETS[0];

  const quote = useMemo(() => {
    const base = side === "yes" ? market.price : 1 - market.price;
    const impact = Math.min(0.28, amount / (2 * market.liquidity));
    const after = Math.min(0.985, base + impact);
    const average = (base + after) / 2;
    const shares = amount / Math.max(0.02, average);
    const fee = amount * 0.003;
    return {
      base,
      after,
      average,
      shares,
      fee,
      payout: shares,
      profit: shares - amount,
    };
  }, [amount, market, side]);

  return (
    <AppWindow
      title="predict.sovereign.sol"
      path={`markets/${market.id}`}
      status={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-cyber/25 bg-cyber/10 px-2 py-0.5 font-mono text-[0.58rem] tracking-[0.12em] uppercase text-cyber">
          <span className="h-1 w-1 rounded-full bg-cyber" /> live
        </span>
      }
    >
      <div className="grid gap-0 md:grid-cols-[1.15fr_1fr]">
        {/* Market list */}
        <div className="border-b border-white/[0.06] md:border-b-0 md:border-r">
          <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
            <span className="mono-label">Discovery</span>
            <span className="font-mono text-[0.6rem] text-faint">4 markets · pm-AMM</span>
          </div>
          <ul className="px-2 pb-2">
            {MARKETS.map((entry, index) => {
              const active = index === selected;
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(index)}
                    aria-pressed={active}
                    className={cn(
                      "group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors duration-300",
                      active ? "bg-white/[0.055] ring-1 ring-inset ring-white/10" : "hover:bg-white/[0.03]",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[0.78rem] text-ivory">{entry.question}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[0.58rem] text-faint">
                        <span className="rounded border border-white/10 px-1 py-px uppercase tracking-wider">
                          {entry.venue}
                        </span>
                        <span>vol {entry.volume}</span>
                        <span className="text-white/15">·</span>
                        <span>closes {entry.closes}</span>
                      </div>
                    </div>
                    <div className="hidden w-14 shrink-0 sm:block">
                      <Sparkline
                        values={entry.spark}
                        showTooltip={false}
                        height={22}
                        tone="gold"
                        className="h-6"
                      />
                    </div>
                    <div className="w-10 shrink-0 text-right">
                      <div className="tnum font-mono text-[0.78rem] text-ivory">
                        {Math.round(entry.price * 100)}
                        <span className="text-[0.55rem] text-faint">¢</span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="overflow-hidden border-t border-white/[0.05] bg-black/25 py-1.5">
            <div className="marquee-track flex w-max gap-6 whitespace-nowrap px-3 font-mono text-[0.58rem] text-faint">
              {[
                "PUMP · new pair 7f3k… mint 42s",
                "POLY · 24h vol $18.4M",
                "RUGCHECK · 3 tokens flagged",
                "SOL/USD 214.38 +1.9%",
                "PUMP · graduation 9c2a…",
                "POLY · 24h vol $18.4M",
                "RUGCHECK · 3 tokens flagged",
                "SOL/USD 214.38 +1.9%",
              ].map((item, index) => (
                <span key={`${item}-${index}`} className="inline-flex items-center gap-1.5">
                  <span className="h-1 w-1 rounded-full bg-gold/50" />
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Ticket */}
        <div className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="mono-label">Outcome market</div>
              <div className="mt-1 text-[0.82rem] leading-snug text-ivory">{market.question}</div>
            </div>
            <Segmented
              size="sm"
              options={[
                { value: "yes", label: "YES" },
                { value: "no", label: "NO" },
              ]}
              value={side}
              onChange={setSide}
            />
          </div>

          <div className="mt-4 rounded-xl border border-white/[0.07] bg-black/30 p-3">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-[0.6rem] tracking-[0.14em] uppercase text-faint">
                Implied
              </span>
              <span className="tnum font-mono text-lg text-ivory">{pct(quote.base)}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-gold to-amber"
                initial={false}
                animate={{ width: `${Math.round(quote.base * 100)}%` }}
                transition={{ duration: 0.6, ease: EASE }}
              />
            </div>
            <div className="mt-2 flex justify-between font-mono text-[0.58rem] text-faint">
              <span>yes {pct(market.price, 0)}</span>
              <span>no {pct(1 - market.price, 0)}</span>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between">
              <span className="mono-label">Collateral</span>
              <div className="flex gap-1">
                {[100, 500, 1000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(preset)}
                    className={cn(
                      "rounded-md border px-1.5 py-0.5 font-mono text-[0.58rem] transition-colors",
                      amount === preset
                        ? "border-gold/40 bg-gold/10 text-gold"
                        : "border-white/10 text-faint hover:text-ivory",
                    )}
                  >
                    ${preset}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5">
              <span className="font-mono text-sm text-faint">$</span>
              <input
                type="number"
                min={10}
                max={5000}
                step={10}
                value={amount}
                onChange={(event) =>
                  setAmount(Math.max(10, Math.min(5000, Number(event.target.value) || 0)))
                }
                aria-label="Collateral amount in USDC"
                className="tnum w-full bg-transparent font-mono text-lg text-ivory outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
              <span className="rounded-full border border-white/10 px-2 py-0.5 font-mono text-[0.6rem] text-muted">
                USDC
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={5000}
              step={10}
              value={amount}
              onChange={(event) => setAmount(Number(event.target.value))}
              aria-label="Collateral slider"
              className="mt-3 h-1 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-gold"
            />
          </div>

          <dl className="mt-4 space-y-1.5 border-t border-white/[0.06] pt-3 font-mono text-[0.68rem]">
            {[
              ["Price impact", `${(quote.after - quote.base > 0 ? "+" : "")}${((quote.after - quote.base) * 100).toFixed(2)}¢`],
              ["Avg fill", pct(quote.average, 2)],
              ["Shares", quote.shares.toFixed(2)],
              ["Fee · 30 bps", usd(quote.fee)],
              ["Payout if correct", usd(quote.payout)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between">
                <dt className="text-faint">{label}</dt>
                <dd className="tnum text-ivory">{value}</dd>
              </div>
            ))}
            <div className="flex items-center justify-between text-cyber">
              <dt>Profit if correct</dt>
              <dd className="tnum">+{usd(quote.profit)}</dd>
            </div>
          </dl>

          <button
            type="button"
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-gold to-amber py-2.5 text-[0.8rem] font-medium text-black transition-transform duration-300 ease-sig hover:-translate-y-px"
          >
            Buy {side.toUpperCase()} · {usd(amount, 0)}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <p className="mt-2 text-center font-mono text-[0.55rem] text-faint">
            pm-AMM · uniform LVR · 30 bps fee · fills simulated locally
          </p>
        </div>
      </div>
    </AppWindow>
  );
}

/* -------------------------------------------------------------------------- */
/* 02 · Shield                                                                 */
/* -------------------------------------------------------------------------- */

const SHIELD_ADDRESS = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

export function ShieldPreview() {
  const reduced = useReducedMotion();
  const [address, setAddress] = useState(SHIELD_ADDRESS);
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState(true);
  const [revealed, setRevealed] = useState<number>(SHIELD_CHECKS.length);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (copied) {
      const timer = window.setTimeout(() => setCopied(false), 1400);
      return () => window.clearTimeout(timer);
    }
  }, [copied]);

  function scan() {
    if (scanning) return;
    if (reduced) {
      setScanned(true);
      setRevealed(SHIELD_CHECKS.length);
      return;
    }
    setScanning(true);
    setScanned(false);
    setRevealed(0);
    const timers = SHIELD_CHECKS.map((_, index) =>
      window.setTimeout(() => setRevealed(index + 1), 180 + index * 130),
    );
    timers.push(
      window.setTimeout(() => {
        setScanning(false);
        setScanned(true);
      }, 180 + SHIELD_CHECKS.length * 130 + 120),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }

  return (
    <AppWindow
      title="shield.sovereign.sol"
      path="deposit"
      status={
        <span className="rounded-full border border-cyber/25 bg-cyber/10 px-2 py-0.5 font-mono text-[0.58rem] tracking-[0.12em] uppercase text-cyber">
          compliance root 0x8f…c21
        </span>
      }
    >
      <div className="grid gap-0 md:grid-cols-[1.05fr_1fr]">
        <div className="border-b border-white/[0.06] p-4 md:border-b-0 md:border-r">
          <div className="mono-label">Shielded deposit</div>
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-white/10 bg-black/35 px-3 py-2.5">
            <Wallet className="h-3.5 w-3.5 shrink-0 text-faint" />
            <input
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              spellCheck={false}
              aria-label="Destination address"
              className="w-full truncate bg-transparent font-mono text-[0.7rem] text-ivory outline-none"
            />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(address).catch(() => {});
                setCopied(true);
              }}
              className="shrink-0 rounded-md border border-white/10 p-1 text-faint transition-colors hover:text-ivory"
              aria-label="Copy address"
            >
              {copied ? <Check className="h-3 w-3 text-cyber" /> : <Copy className="h-3 w-3" />}
            </button>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            {[
              ["Amount", "12,500", "USDC"],
              ["Fee", "0.10", "%"],
              ["Relayer", "none", "self"],
            ].map(([label, value, unit]) => (
              <div key={label} className="rounded-lg border border-white/[0.07] bg-black/25 p-2">
                <div className="font-mono text-[0.55rem] tracking-[0.1em] uppercase text-faint">
                  {label}
                </div>
                <div className="tnum mt-0.5 font-mono text-[0.76rem] text-ivory">
                  {value}
                  <span className="ml-0.5 text-[0.55rem] text-faint">{unit}</span>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={scan}
            className={cn(
              "mt-3 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-[0.8rem] font-medium transition-all duration-300 ease-sig",
              scanning
                ? "cursor-progress bg-white/[0.06] text-muted"
                : "bg-gradient-to-b from-gold to-amber text-black hover:-translate-y-px",
            )}
          >
            <ScanLine className={cn("h-3.5 w-3.5", scanning && "animate-pulse")} />
            {scanning ? "Verifying proof…" : scanned ? "Re-run pre-flight" : "Verify before signing"}
          </button>

          <div className="mt-3 flex items-start gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
            <Lock className="mt-0.5 h-3 w-3 shrink-0 text-cyber" />
            <p className="text-[0.63rem] leading-relaxed text-faint">
              Deposit notes stay client-side. The withdrawal carries a membership proof, not a
              history — the pool can prove what it is not.
            </p>
          </div>

          <div className="mt-3 flex items-center justify-between font-mono text-[0.58rem] text-faint">
            <span>nullifiers 41,208</span>
            <span>set depth 24</span>
            <span>tree 0x9c…4be</span>
          </div>
        </div>

        <div className="relative overflow-hidden p-4">
          {scanning ? (
            <div
              aria-hidden
              className="scan-sweep pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-transparent via-cyber/15 to-transparent"
            />
          ) : null}

          <div className="flex items-center justify-between">
            <span className="mono-label">Pre-flight</span>
            <span
              className={cn(
                "font-mono text-[0.58rem] tracking-[0.12em] uppercase",
                scanned ? "text-cyber" : "text-faint",
              )}
            >
              {scanned ? "6/6 passed" : "checking"}
            </span>
          </div>

          <div className="mt-3 flex justify-center">
            <Gauge
              score={98}
              size={150}
              label={scanned ? "compliant" : "verifying"}
              caption="Association-set membership, sanction screen and nullifier state all pass."
            />
          </div>

          <ul className="mt-4 space-y-1.5">
            {SHIELD_CHECKS.map((check, index) => {
              const visible = index < revealed;
              return (
                <li
                  key={check.label}
                  className={cn(
                    "flex items-start gap-2 transition-all duration-500 ease-sig",
                    visible ? "opacity-100" : "opacity-25",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border",
                      visible
                        ? "border-cyber/40 bg-cyber/15 text-cyber"
                        : "border-white/10 text-faint",
                    )}
                  >
                    <Check className="h-2.5 w-2.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[0.7rem] text-ivory/90">{check.label}</div>
                    <div className="truncate font-mono text-[0.55rem] text-faint">{check.detail}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </AppWindow>
  );
}

/* -------------------------------------------------------------------------- */
/* 03 · Signal                                                                 */
/* -------------------------------------------------------------------------- */

const RANGES = [
  { value: "24H", label: "24H" },
  { value: "7D", label: "7D" },
  { value: "30D", label: "30D" },
] as const;

export function SignalPreview() {
  const [range, setRange] = useState<(typeof RANGES)[number]["value"]>("7D");
  const [chain, setChain] = useState("Solana");

  const series = useMemo(() => {
    if (range === "24H") return SIGNAL_SERIES.slice(-10);
    if (range === "30D") return SIGNAL_SERIES;
    return SIGNAL_SERIES.slice(-16);
  }, [range]);

  const total = 148_920;

  return (
    <AppWindow
      title="signal.sovereign.sol"
      path="portfolio"
      status={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.12em] text-muted">
          <Zap className="h-2.5 w-2.5 text-gold" /> 1,284 series
        </span>
      }
    >
      <div className="grid gap-0 md:grid-cols-[1.25fr_1fr]">
        <div className="border-b border-white/[0.06] p-4 md:border-b-0 md:border-r">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="mono-label">Net asset value</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="tnum font-mono text-2xl text-ivory">{usd(total, 0)}</span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-cyber/10 px-1.5 py-0.5 font-mono text-[0.6rem] text-cyber">
                  <TrendingUp className="h-2.5 w-2.5" /> +6.42%
                </span>
              </div>
            </div>
            <Segmented
              size="sm"
              options={RANGES.map((entry) => ({ value: entry.value, label: entry.label }))}
              value={range}
              onChange={setRange}
            />
          </div>

          <div className="mt-4 h-32">
            <Sparkline
              values={series}
              className="h-full"
              height={44}
              format={(value) => usd(value * 1000, 0)}
            />
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            {[
              ["24h P&L", "+$8,942", "text-cyber"],
              ["Realised", "+$31,204", "text-ivory"],
              ["Drawdown", "−4.1%", "text-amber"],
            ].map(([label, value, tone]) => (
              <div key={label} className="rounded-lg border border-white/[0.07] bg-black/25 p-2">
                <div className="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-faint">
                  {label}
                </div>
                <div className={cn("tnum mt-0.5 font-mono text-[0.76rem]", tone)}>{value}</div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap gap-1">
            {SIGNAL_CHAINS.map((entry) => (
              <button
                key={entry.name}
                type="button"
                onClick={() => setChain(entry.name)}
                className={cn(
                  "rounded-full border px-2 py-1 font-mono text-[0.6rem] transition-colors duration-300",
                  chain === entry.name
                    ? "border-gold/40 bg-gold/10 text-gold"
                    : "border-white/10 text-faint hover:text-ivory",
                )}
              >
                {entry.ticker}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4">
          <div className="mono-label">Allocation</div>
          <ul className="mt-2 space-y-2">
            {SIGNAL_CHAINS.map((entry) => {
              const active = entry.name === chain;
              return (
                <li key={entry.name}>
                  <div className="flex items-center justify-between font-mono text-[0.65rem]">
                    <span className={active ? "text-ivory" : "text-muted"}>{entry.name}</span>
                    <span className="tnum text-faint">
                      {entry.weight}%{" "}
                      <span className={entry.change >= 0 ? "text-cyber" : "text-amber"}>
                        {entry.change >= 0 ? "+" : ""}
                        {entry.change}%
                      </span>
                    </span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <motion.div
                      initial={false}
                      animate={{ width: `${entry.weight}%`, opacity: active ? 1 : 0.55 }}
                      transition={{ duration: 0.5, ease: EASE }}
                      className="h-full rounded-full"
                      style={{ background: entry.color }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 flex items-center justify-between">
            <span className="mono-label">Perp feeds</span>
            <span className="font-mono text-[0.55rem] text-faint">funding · 8h</span>
          </div>
          <ul className="mt-2 divide-y divide-white/[0.05]">
            {SIGNAL_FEEDS.map((feed) => (
              <li key={feed.pair} className="flex items-center justify-between py-1.5">
                <div className="min-w-0">
                  <div className="truncate font-mono text-[0.68rem] text-ivory">{feed.pair}</div>
                  <div className="font-mono text-[0.55rem] text-faint">{feed.venue}</div>
                </div>
                <div className="text-right">
                  <div className="tnum font-mono text-[0.66rem] text-ivory">{feed.oi}</div>
                  <div
                    className={cn(
                      "tnum flex items-center justify-end gap-0.5 font-mono text-[0.55rem]",
                      feed.change >= 0 ? "text-cyber" : "text-amber",
                    )}
                  >
                    {feed.change >= 0 ? (
                      <TrendingUp className="h-2.5 w-2.5" />
                    ) : (
                      <TrendingDown className="h-2.5 w-2.5" />
                    )}
                    {feed.funding}
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-2">
            <Sparkles className="h-3 w-3 shrink-0 text-gold" />
            <p className="text-[0.6rem] leading-snug text-faint">
              Whale alert: 2 wallets moved 184k SOL to perp margin in 40m.
            </p>
          </div>
        </div>
      </div>
    </AppWindow>
  );
}

/* -------------------------------------------------------------------------- */
/* 04 · Guild                                                                  */
/* -------------------------------------------------------------------------- */

export function GuildPreview() {
  const [stake, setStake] = useState(25_000);
  const [voted, setVoted] = useState<string | null>(null);

  const xp = 8420;
  const nextTier = 12_000;
  const progress = Math.min(100, Math.round((xp / nextTier) * 100));

  return (
    <AppWindow
      title="guild.sovereign.sol"
      path="vault"
      status={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/25 bg-gold/10 px-2 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.12em] text-gold">
          obsidian
        </span>
      }
    >
      <div className="grid gap-0 md:grid-cols-[1fr_1.05fr]">
        <div className="border-b border-white/[0.06] p-4 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between">
            <div>
              <div className="mono-label">Guild standing</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="tnum font-mono text-2xl text-ivory">{xp.toLocaleString()}</span>
                <span className="font-mono text-[0.6rem] text-faint">XP</span>
              </div>
            </div>
            <div className="rounded-lg border border-gold/25 bg-gold/[0.07] px-2 py-1 text-right">
              <div className="font-mono text-[0.55rem] uppercase tracking-[0.12em] text-gold">
                tier
              </div>
              <div className="font-mono text-[0.7rem] text-ivory">Obsidian</div>
            </div>
          </div>

          <div className="mt-3">
            <div className="flex justify-between font-mono text-[0.58rem] text-faint">
              <span>Silver → Gold</span>
              <span className="tnum">
                {xp.toLocaleString()} / {nextTier.toLocaleString()}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
              <motion.div
                initial={{ width: 0 }}
                whileInView={{ width: `${progress}%` }}
                viewport={{ once: true }}
                transition={{ duration: 1.2, ease: EASE }}
                className="h-full rounded-full bg-gradient-to-r from-gold to-amber"
              />
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {GUILD_COURSES.map((course) => (
              <div key={course.title}>
                <div className="flex items-center justify-between font-mono text-[0.62rem]">
                  <span className="truncate text-muted">{course.title}</span>
                  <span className={cn("tnum", course.done === course.total ? "text-cyber" : "text-faint")}>
                    {course.done}/{course.total}
                  </span>
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.05]">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      course.done === course.total ? "bg-cyber" : "bg-white/25",
                    )}
                    style={{ width: `${(course.done / course.total) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-white/[0.07] bg-black/30 p-3">
            <div className="flex items-center justify-between">
              <span className="mono-label">Stake SOV</span>
              <span className="font-mono text-[0.6rem] text-cyber">8.4% APR</span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="number"
                value={stake}
                min={1000}
                step={1000}
                onChange={(event) => setStake(Math.max(1000, Number(event.target.value) || 0))}
                aria-label="Stake amount"
                className="tnum w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[0.78rem] text-ivory outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button
                type="button"
                className="shrink-0 rounded-lg bg-gradient-to-b from-gold to-amber px-3 py-1.5 font-mono text-[0.65rem] text-black"
              >
                Stake
              </button>
            </div>
            <div className="mt-2 flex justify-between font-mono text-[0.55rem] text-faint">
              <span>discount {(stake >= 50_000 ? 35 : stake >= 10_000 ? 20 : 10)}%</span>
              <span>weight {stake >= 50_000 ? "2×" : stake >= 10_000 ? "1.4×" : "1×"}</span>
            </div>
          </div>
        </div>

        <div className="p-4">
          <div className="flex items-center justify-between">
            <span className="mono-label">Governance</span>
            <span className="font-mono text-[0.55rem] text-faint">quorum 71%</span>
          </div>
          <ul className="mt-2 space-y-2">
            {GUILD_PROPOSALS.map((proposal) => (
              <li
                key={proposal.id}
                className="rounded-xl border border-white/[0.07] bg-black/25 p-2.5 transition-colors duration-300 hover:border-gold/25"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[0.55rem] uppercase tracking-[0.12em] text-faint">
                      {proposal.id}
                    </div>
                    <div className="truncate text-[0.72rem] text-ivory">{proposal.title}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setVoted(proposal.id)}
                    className={cn(
                      "shrink-0 rounded-full border px-2 py-1 font-mono text-[0.55rem] transition-colors",
                      voted === proposal.id
                        ? "border-cyber/40 bg-cyber/10 text-cyber"
                        : "border-white/10 text-muted hover:border-gold/40 hover:text-gold",
                    )}
                  >
                    {voted === proposal.id ? "voted ✓" : "vote"}
                  </button>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      proposal.for >= 50 ? "bg-gold" : "bg-white/25",
                    )}
                    style={{ width: `${proposal.for}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between font-mono text-[0.55rem] text-faint">
                  <span>{proposal.for}% for</span>
                  <span>{proposal.status}</span>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
            <Gavel className="h-3 w-3 shrink-0 text-gold" />
            <p className="text-[0.6rem] leading-snug text-faint">
              Voting power is stake-weighted and time-locked; the fee switch only moves with quorum.
            </p>
          </div>

          <div className="mt-3 flex items-center justify-between font-mono text-[0.58rem] text-faint">
            <span className="inline-flex items-center gap-1">
              <Vote className="h-3 w-3" /> 3 open
            </span>
            <span>delegates 1,204</span>
            <span>epoch 42</span>
          </div>
        </div>
      </div>
    </AppWindow>
  );
}

/* -------------------------------------------------------------------------- */
/* Switcher                                                                    */
/* -------------------------------------------------------------------------- */

export const PREVIEWS = {
  predict: PredictPreview,
  shield: ShieldPreview,
  signal: SignalPreview,
  guild: GuildPreview,
} as const;

export function PreviewStage({ active }: { active: keyof typeof PREVIEWS }) {
  const Component = PREVIEWS[active];
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={active}
        initial={{ opacity: 0, y: 14, scale: 0.995 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -10, scale: 0.995 }}
        transition={{ duration: 0.5, ease: EASE }}
      >
        <Component />
      </motion.div>
    </AnimatePresence>
  );
}
