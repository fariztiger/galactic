"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ClipboardPaste,
  Flame,
  Lock,
  ScanLine,
  Trophy,
} from "lucide-react";
import { motion } from "motion/react";
import {
  APPS,
  GUILD_COURSES,
  MARKETS,
  SHIELD_CHECKS,
  SIGNAL_CHAINS,
  SIGNAL_SERIES,
  TIERS,
} from "@/lib/data";
import { Gauge, SectionHead, Sparkline, SpotlightCard, cn } from "./ui";

const EASE = [0.16, 1, 0.3, 1] as const;

const appByKey = (key: string) => APPS.find((app) => app.key === key)!;

function CardShell({
  appKey,
  span,
  children,
  footer,
}: {
  appKey: string;
  span: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  const app = appByKey(appKey);
  const Icon = app.icon;
  return (
    <SpotlightCard className={cn("group/card flex flex-col", span)}>
      <div className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-gold">
                <Icon className="h-3.5 w-3.5" />
              </span>
              <span className="mono-label text-[0.6rem]">
                {app.index} · {app.role}
              </span>
            </div>
            <h3 className="mt-3 text-[1.35rem] font-semibold tracking-[-0.02em] text-ivory">
              {app.name}
            </h3>
            <p className="mt-1.5 max-w-[42ch] text-[0.85rem] leading-relaxed text-muted">
              {app.tagline}
            </p>
          </div>
        </div>
        {children}
      </div>
      <div className="mt-auto flex items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-3 sm:px-6">
        <div className="min-w-0">
          <div className="font-mono text-[0.55rem] uppercase tracking-[0.12em] text-faint">
            {app.metric.label}
          </div>
          <div className="tnum font-mono text-[0.78rem] text-ivory">{app.metric.value}</div>
        </div>
        {footer}
      </div>
    </SpotlightCard>
  );
}

/* -------------------------------------------------------------------------- */
/* Card 1 · Predict — mini trade ticket                                        */
/* -------------------------------------------------------------------------- */

function MiniTicket() {
  const market = MARKETS[0];
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [amount, setAmount] = useState(750);

  const quote = useMemo(() => {
    const base = side === "yes" ? market.price : 1 - market.price;
    const impact = Math.min(0.24, amount / (2 * market.liquidity));
    const after = Math.min(0.98, base + impact);
    return { base, after, shares: amount / ((base + after) / 2) };
  }, [amount, market, side]);

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-black/30 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-[0.78rem] text-ivory">{market.question}</div>
          <div className="mt-0.5 font-mono text-[0.55rem] text-faint">
            vol {market.volume} · closes {market.closes}
          </div>
        </div>
        <div className="flex shrink-0 rounded-full border border-white/10 bg-black/40 p-0.5">
          {(["yes", "no"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setSide(option)}
              aria-pressed={side === option}
              className={cn(
                "rounded-full px-2 py-1 font-mono text-[0.58rem] uppercase transition-colors duration-300",
                side === option
                  ? option === "yes"
                    ? "bg-gold text-black"
                    : "bg-cyber/20 text-cyber"
                  : "text-faint hover:text-ivory",
              )}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="flex-1">
          <div className="flex justify-between font-mono text-[0.55rem] text-faint">
            <span>implied</span>
            <span className="tnum text-ivory">{(quote.base * 100).toFixed(0)}¢ → {(quote.after * 100).toFixed(1)}¢</span>
          </div>
          <input
            type="range"
            min={50}
            max={2500}
            step={50}
            value={amount}
            onChange={(event) => setAmount(Number(event.target.value))}
            aria-label="Trade size"
            className="mt-2 h-1 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-gold"
          />
        </div>
        <div className="shrink-0 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-right">
          <div className="font-mono text-[0.5rem] uppercase tracking-[0.1em] text-faint">size</div>
          <div className="tnum font-mono text-[0.72rem] text-ivory">${amount}</div>
        </div>
        <div className="shrink-0 rounded-lg border border-cyber/20 bg-cyber/[0.07] px-2 py-1 text-right">
          <div className="font-mono text-[0.5rem] uppercase tracking-[0.1em] text-cyber/70">payout</div>
          <div className="tnum font-mono text-[0.72rem] text-cyber">${quote.shares.toFixed(0)}</div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Card 2 · Shield — scan a pasted address                                     */
/* -------------------------------------------------------------------------- */

function MiniScan() {
  const [address, setAddress] = useState("");
  const [state, setState] = useState<"idle" | "scanning" | "done">("done");
  const ready = state === "done";

  function paste() {
    setAddress("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");
    setState("scanning");
    window.setTimeout(() => setState("done"), 900);
  }

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-black/30 p-3.5">
      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-2.5 py-2">
        <ScanLine className="h-3.5 w-3.5 shrink-0 text-faint" />
        <input
          value={address}
          onChange={(event) => {
            setAddress(event.target.value);
            setState("idle");
          }}
          placeholder="Paste a mint or program address…"
          spellCheck={false}
          aria-label="Address to scan"
          className="w-full truncate bg-transparent font-mono text-[0.66rem] text-ivory placeholder:text-faint/60 outline-none"
        />
        <button
          type="button"
          onClick={paste}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/10 px-1.5 py-1 font-mono text-[0.55rem] text-muted transition-colors hover:border-gold/40 hover:text-gold"
        >
          <ClipboardPaste className="h-2.5 w-2.5" /> paste
        </button>
      </div>

      <div className="mt-3 flex items-center gap-4">
        <Gauge score={98} size={104} label={ready ? "safe" : "scanning"} />
        <ul className="min-w-0 flex-1 space-y-1.5">
          {SHIELD_CHECKS.slice(0, 4).map((check) => (
            <li key={check.label} className="flex items-start gap-1.5">
              <span className="mt-0.5 flex h-3 w-3 shrink-0 items-center justify-center rounded-full border border-cyber/40 bg-cyber/15">
                <Check className="h-2 w-2 text-cyber" />
              </span>
              <span className="truncate text-[0.66rem] text-muted">{check.label}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-2 flex items-center gap-1.5 font-mono text-[0.55rem] text-faint">
        <Lock className="h-2.5 w-2.5 text-cyber" />
        {address ? `${address.slice(0, 6)}…${address.slice(-4)} · 6/6 checks` : "no address · showing last scan"}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Card 3 · Signal — sparkline + chains                                        */
/* -------------------------------------------------------------------------- */

function MiniChart() {
  const [chain, setChain] = useState("Solana");
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-black/30 p-3.5">
      <div className="flex items-baseline justify-between">
        <div>
          <div className="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-faint">
            Net asset value
          </div>
          <div className="tnum mt-0.5 font-mono text-base text-ivory">$148,920</div>
        </div>
        <span className="rounded-full bg-cyber/10 px-1.5 py-0.5 font-mono text-[0.58rem] text-cyber">
          +6.42%
        </span>
      </div>
      <div className="mt-2 h-16">
        <Sparkline
          values={SIGNAL_SERIES}
          className="h-full"
          height={40}
          format={(value) => `$${(value * 1000).toFixed(0)}`}
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {SIGNAL_CHAINS.map((entry) => (
          <button
            key={entry.name}
            type="button"
            onClick={() => setChain(entry.name)}
            className={cn(
              "rounded-full border px-1.5 py-0.5 font-mono text-[0.55rem] transition-colors duration-300",
              chain === entry.name
                ? "border-gold/40 bg-gold/10 text-gold"
                : "border-white/10 text-faint hover:text-ivory",
            )}
          >
            {entry.ticker} · {entry.weight}%
          </button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Card 4 · Guild — tiers + quick actions                                      */
/* -------------------------------------------------------------------------- */

function MiniTiers() {
  const [tier, setTier] = useState("Gold");
  const current = TIERS.find((entry) => entry.name === tier) ?? TIERS[2];

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-black/30 p-3.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Trophy className="h-3 w-3 text-gold" />
          <span className="font-mono text-[0.55rem] uppercase tracking-[0.1em] text-faint">
            Tier perks
          </span>
        </div>
        <span className="font-mono text-[0.55rem] text-faint">stake · discount · vote</span>
      </div>

      <div className="mt-2 grid grid-cols-4 gap-1">
        {TIERS.map((entry) => {
          const active = entry.name === tier;
          return (
            <button
              key={entry.name}
              type="button"
              onClick={() => setTier(entry.name)}
              aria-pressed={active}
              className={cn(
                "rounded-lg border px-1 py-1.5 text-center transition-all duration-300",
                active
                  ? "border-gold/40 bg-gold/[0.09] text-ivory"
                  : "border-white/[0.07] text-faint hover:text-ivory",
              )}
            >
              <div className="truncate font-mono text-[0.55rem]">{entry.name}</div>
              <div className="tnum font-mono text-[0.5rem] text-faint">{entry.stake}</div>
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-between rounded-lg border border-white/[0.07] bg-white/[0.02] px-2 py-1.5 font-mono text-[0.58rem]">
        <span className="text-faint">fee discount</span>
        <span className="tnum text-gold">{current.discount}</span>
        <span className="text-faint">weight</span>
        <span className="tnum text-ivory">{current.weight}</span>
        <span className="text-faint">proof rebate</span>
        <span className="tnum text-cyber">{current.proofRebate}</span>
      </div>

      <div className="mt-2 grid grid-cols-3 gap-1">
        {[
          { label: "Continue", detail: "pm-AMM 11/12", icon: Flame },
          { label: "Vote", detail: "SIP-14 open", icon: Check },
          { label: "Stake", detail: "8.4% APR", icon: Trophy },
        ].map((action) => (
          <button
            key={action.label}
            type="button"
            className="group/action rounded-lg border border-white/[0.07] bg-white/[0.02] px-1.5 py-1.5 text-left transition-colors duration-300 hover:border-gold/30 hover:bg-gold/[0.06]"
          >
            <action.icon className="h-2.5 w-2.5 text-faint group-hover/action:text-gold" />
            <div className="mt-1 truncate font-mono text-[0.55rem] text-ivory">{action.label}</div>
            <div className="truncate font-mono text-[0.48rem] text-faint">{action.detail}</div>
          </button>
        ))}
      </div>

      <div className="mt-2 flex items-center justify-between font-mono text-[0.55rem] text-faint">
        <span>{GUILD_COURSES[1].done}/{GUILD_COURSES[1].total} lessons</span>
        <span className="text-gold">8,420 XP</span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Section                                                                     */
/* -------------------------------------------------------------------------- */

function OpenLink({ href, label = "Open app" }: { href: string; label?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="group/link inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[0.72rem] text-muted transition-all duration-300 ease-sig hover:border-gold/40 hover:text-gold"
    >
      {label}
      <ArrowUpRight className="h-3 w-3 transition-transform duration-300 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
    </a>
  );
}

export function Bento() {
  return (
    <section id="ecosystem" className="relative scroll-mt-28 px-5 py-24 sm:py-28">
      <div className="mx-auto max-w-[1180px]">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHead
            eyebrow="Core ecosystem"
            title={
              <>
                Four apps that behave
                <br className="hidden sm:block" /> like one product.
              </>
            }
            lede="Each app is useful alone. Together they share a session, a risk model and a token — so a position opened in Predict is already known to Shield and priced by Signal."
          />
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7, ease: EASE }}
            className="flex shrink-0 items-center gap-2 font-mono text-[0.62rem] text-faint"
          >
            <span className="h-1 w-1 rounded-full bg-cyber" />
            one session · four surfaces
          </motion.div>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-12">
          <CardShell appKey="predict" span="md:col-span-7" footer={<OpenLink href={appByKey("predict").href} />}>
            <MiniTicket />
          </CardShell>

          <CardShell appKey="shield" span="md:col-span-5" footer={<OpenLink href={appByKey("shield").href} />}>
            <MiniScan />
          </CardShell>

          <CardShell appKey="signal" span="md:col-span-5" footer={<OpenLink href={appByKey("signal").href} />}>
            <MiniChart />
          </CardShell>

          <CardShell appKey="guild" span="md:col-span-7" footer={<OpenLink href={appByKey("guild").href} />}>
            <MiniTiers />
          </CardShell>
        </div>
      </div>
    </section>
  );
}
