"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowRight, FileCheck2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { APPS, BRAND, TELEMETRY, type AppKey } from "@/lib/data";
import { CountUp, Eyebrow, LiveDot, cn } from "./ui";
import { PreviewStage } from "./previews";

const EASE = [0.16, 1, 0.3, 1] as const;

export function Hero() {
  const reduced = useReducedMotion();
  const [active, setActive] = useState<AppKey>("predict");
  const tabsRef = useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const index = APPS.findIndex((app) => app.key === active);
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % APPS.length
        : (index - 1 + APPS.length) % APPS.length;
    const app = APPS[next];
    if (!app) return;
    setActive(app.key);
    tabsRef.current[next]?.focus();
  }

  const fade = (delay: number) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 22 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.9, delay, ease: EASE },
        };

  return (
    <section id="top" className="relative overflow-hidden px-5 pt-28 sm:pt-32">
      {/* Stage light */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="grid-fade absolute inset-x-0 top-0 h-[720px] opacity-70" />
        <div className="absolute left-1/2 top-[120px] h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-gold/[0.07] blur-[120px]" />
      </div>

      <div className="mx-auto max-w-[1180px]">
        <motion.div {...fade(0.05)} className="flex justify-center">
          <span className="inline-flex items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.03] py-1.5 pl-2 pr-3.5 backdrop-blur">
            <span className="rounded-full bg-gold/15 px-2 py-0.5 font-mono text-[0.6rem] tracking-[0.14em] uppercase text-gold">
              New
            </span>
            <span className="text-[0.76rem] text-muted">
              Shield proofs <span className="text-ivory">1.9s p95</span> after the Keccak path
            </span>
            <ArrowRight className="h-3 w-3 text-faint" />
          </span>
        </motion.div>

        <motion.h1
          {...fade(0.12)}
          className="mx-auto mt-7 text-center text-display font-semibold text-ivory"
        >
          One key. Four apps.
          <br className="hidden sm:block" />{" "}
          Your workflow, <span className="text-gradient-gold">sovereign</span>.
        </motion.h1>

        <motion.p
          {...fade(0.2)}
          className="mx-auto mt-6 max-w-[52ch] text-balance text-center text-[1.02rem] leading-relaxed text-muted"
        >
          {BRAND.blurb}
        </motion.p>

        <motion.div
          {...fade(0.28)}
          className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row"
        >
          <a
            href="#ecosystem"
            className="group inline-flex items-center gap-2 rounded-full bg-gradient-to-b from-gold to-amber px-6 py-3.5 text-[0.92rem] font-medium text-black shadow-[0_14px_44px_-14px_rgba(234,179,8,0.65)] transition-all duration-500 ease-sig hover:-translate-y-0.5 hover:shadow-[0_20px_54px_-12px_rgba(234,179,8,0.8)]"
          >
            Launch App Suite
            <ArrowRight className="h-4 w-4 transition-transform duration-500 ease-sig group-hover:translate-x-0.5" />
          </a>
          <a
            href="#docs"
            className="group inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.025] px-5 py-3.5 text-[0.92rem] text-ivory backdrop-blur transition-all duration-500 ease-sig hover:border-gold/35 hover:bg-white/[0.05]"
          >
            <FileCheck2 className="h-4 w-4 text-muted transition-colors group-hover:text-gold" />
            Read whitepaper / audits
          </a>
        </motion.div>

        {/* Telemetry */}
        <motion.dl
          {...fade(0.36)}
          className="mx-auto mt-12 flex max-w-2xl flex-col items-stretch justify-center divide-y divide-white/[0.07] rounded-2xl border border-white/[0.07] bg-white/[0.02] px-2 py-1 backdrop-blur-sm sm:flex-row sm:divide-x sm:divide-y-0 sm:rounded-full sm:px-1"
        >
          {TELEMETRY.map((metric) => (
            <div key={metric.label} className="flex-1 px-5 py-3 text-center">
              <dd className="font-mono text-[1.05rem] text-ivory">
                <CountUp
                  value={metric.value}
                  decimals={metric.decimals}
                  prefix={metric.prefix}
                  suffix={metric.suffix}
                />
              </dd>
              <dt className="mono-label mt-1 text-[0.6rem]">{metric.label}</dt>
            </div>
          ))}
        </motion.dl>

        <motion.p
          {...fade(0.42)}
          className="mt-4 flex items-center justify-center gap-2 text-center"
        >
          <LiveDot>Solana mainnet · devnet</LiveDot>
          <span className="font-mono text-[0.6rem] text-faint">9 networks indexed</span>
        </motion.p>

        {/* Switcher */}
        <div className="mt-14">
          <div className="flex flex-col items-center gap-3">
            <Eyebrow tone="muted">The suite</Eyebrow>
            <div
              role="tablist"
              aria-label="App previews"
              onKeyDown={onKeyDown}
              className="flex w-full max-w-3xl flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/[0.08] bg-[#0B0D11]/70 p-1.5 backdrop-blur-xl sm:flex-nowrap sm:rounded-full"
            >
              {APPS.map((app, index) => {
                const selected = app.key === active;
                return (
                  <button
                    key={app.key}
                    ref={(node) => {
                      tabsRef.current[index] = node;
                    }}
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    type="button"
                    onClick={() => setActive(app.key)}
                    className={cn(
                      "relative flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-3 py-2.5 text-left transition-colors duration-300 sm:px-4",
                      selected ? "text-ivory" : "text-muted hover:text-ivory/90",
                    )}
                  >
                    {selected ? (
                      <motion.span
                        layoutId="switch-pill"
                        className="absolute inset-0 rounded-full border border-white/10 bg-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                        transition={{ duration: 0.5, ease: EASE }}
                      />
                    ) : null}
                    <span
                      className={cn(
                        "relative font-mono text-[0.6rem]",
                        selected ? "text-gold" : "text-faint",
                      )}
                    >
                      {app.index}
                    </span>
                    <span className="relative truncate text-[0.8rem]">{app.name}</span>
                    <span className="relative hidden truncate font-mono text-[0.58rem] text-faint xl:inline">
                      {app.role}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="max-w-md text-center font-mono text-[0.62rem] leading-relaxed text-faint">
              {APPS.find((app) => app.key === active)?.tagline}
            </p>
          </div>

          <div className="relative mx-auto mt-8 max-w-[1080px]">
            <div
              aria-hidden
              className="absolute -inset-x-10 -top-6 bottom-0 -z-10 rounded-[36px] bg-gradient-to-b from-gold/[0.05] to-transparent blur-2xl"
            />
            <PreviewStage active={active} />
          </div>

          <div className="mt-6 flex items-center justify-center gap-2 font-mono text-[0.6rem] text-faint">
            <ArrowDown className="h-3 w-3" />
            Scroll for the ecosystem
          </div>
        </div>
      </div>
    </section>
  );
}
