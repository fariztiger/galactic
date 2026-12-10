"use client";

import { ArrowUpRight, Bug, Fingerprint, KeyRound, Scale, ShieldCheck, Vault } from "lucide-react";
import { motion } from "motion/react";
import { AUDIT_PARTNERS, TIERS } from "@/lib/data";
import { Eyebrow, SpotlightCard, cn } from "./ui";

const EASE = [0.16, 1, 0.3, 1] as const;

const PILLARS = [
  {
    id: "01",
    icon: Fingerprint,
    title: "Non-custodial architecture",
    lede: "You retain 100% of key ownership. The suite never sees a seed phrase.",
    points: [
      "Keys are generated in the wallet, never transmitted",
      "Session keys are scoped per app, expiring, revocable",
      "Recovery uses a pre-registered PQ key, not a custodian",
    ],
    href: "#docs",
    link: "Threat model",
  },
  {
    id: "02",
    icon: Bug,
    title: "Audits & bug bounty",
    lede: "Independent review, continuous invariants, and a bounty that pays before an exploit does.",
    points: [
      "Programs frozen behind a timelock during review",
      "Invariant fuzzing on the pm-AMM curve and pool trees",
      "Publication of post-mortems within 72 hours",
    ],
    href: "#docs",
    link: "Reports",
  },
  {
    id: "03",
    icon: Vault,
    title: "Unified token utility",
    lede: "One token, four surfaces: fee discounts, staking weight and governance over the fee switch.",
    points: [
      "Fee discount applies across Predict, Shield and Signal",
      "Stake-weighted voting, time-locked against flash governance",
      "Shield proof rebates scale with tier",
    ],
    href: "#docs",
    link: "Tokenomics",
  },
] as const;

export function Trust() {
  return (
    <section id="utility" className="relative scroll-mt-28 px-5 py-24 sm:py-28">
      <div className="mx-auto max-w-[1180px]">
        <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <Eyebrow>Institutional trust</Eyebrow>
            <h2 className="mt-4 text-balance text-3xl font-semibold tracking-[-0.03em] text-ivory sm:text-4xl">
              Built to be audited, not just admired.
            </h2>
            <p className="mt-4 max-w-xl text-[0.975rem] leading-relaxed text-muted">
              Privacy claims are worthless if nobody can check them. Every guarantee below has an
              artefact behind it — a test, a report, or a program you can read.
            </p>
          </div>

          <div className="flex items-center gap-4 rounded-full border border-white/[0.08] bg-white/[0.02] px-4 py-2.5 backdrop-blur">
            <div>
              <div className="font-mono text-[0.55rem] uppercase tracking-[0.14em] text-faint">
                SOV
              </div>
              <div className="tnum font-mono text-[0.86rem] text-ivory">$0.0412</div>
            </div>
            <div className="h-6 w-px bg-white/10" />
            <div>
              <div className="font-mono text-[0.55rem] uppercase tracking-[0.14em] text-faint">
                24h
              </div>
              <div className="tnum font-mono text-[0.86rem] text-cyber">+4.82%</div>
            </div>
            <div className="h-6 w-px bg-white/10" />
            <div>
              <div className="font-mono text-[0.55rem] uppercase tracking-[0.14em] text-faint">
                Staked
              </div>
              <div className="tnum font-mono text-[0.86rem] text-ivory">41.8%</div>
            </div>
          </div>
        </div>

        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          {PILLARS.map((pillar, index) => (
            <motion.div
              key={pillar.id}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.7, delay: index * 0.06, ease: EASE }}
            >
              <SpotlightCard className="h-full">
                <div className="flex h-full flex-col p-5 sm:p-6">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-gold">
                      <pillar.icon className="h-4 w-4" />
                    </span>
                    <span className="font-mono text-[0.6rem] text-faint">{pillar.id}</span>
                  </div>
                  <h3 className="mt-4 text-[1.05rem] font-medium text-ivory">{pillar.title}</h3>
                  <p className="mt-2 text-[0.85rem] leading-relaxed text-muted">{pillar.lede}</p>
                  <ul className="mt-4 space-y-2">
                    {pillar.points.map((point) => (
                      <li key={point} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-gold/70" />
                        <span className="text-[0.78rem] leading-relaxed text-muted">{point}</span>
                      </li>
                    ))}
                  </ul>

                  {pillar.id === "02" ? (
                    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4">
                      {AUDIT_PARTNERS.map((partner) => (
                        <span
                          key={partner}
                          className="rounded-md border border-white/10 bg-white/[0.02] px-2 py-1 font-mono text-[0.55rem] tracking-[0.08em] uppercase text-faint"
                        >
                          {partner}
                        </span>
                      ))}
                      <span className="rounded-md border border-cyber/25 bg-cyber/[0.07] px-2 py-1 font-mono text-[0.55rem] tracking-[0.08em] uppercase text-cyber">
                        $250k bounty
                      </span>
                    </div>
                  ) : null}

                  {pillar.id === "03" ? (
                    <div className="mt-5 space-y-1.5 border-t border-white/[0.06] pt-4">
                      <div className="grid grid-cols-[1fr_auto_auto_auto] gap-2 pb-1 font-mono text-[0.5rem] uppercase tracking-[0.1em] text-faint">
                        <span>tier</span>
                        <span>stake</span>
                        <span>fee</span>
                        <span>rebate</span>
                      </div>
                      {TIERS.map((tier) => (
                        <div
                          key={tier.name}
                          className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 font-mono text-[0.58rem]"
                        >
                          <span className={cn(tier.name === "Gold" ? "text-gold" : "text-muted")}>
                            {tier.name}
                          </span>
                          <span className="text-faint">{tier.stake}</span>
                          <span className="text-ivory">{tier.discount}</span>
                          <span className="text-cyber">{tier.proofRebate}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <a
                    href={pillar.href}
                    className="group mt-auto inline-flex items-center gap-1.5 pt-5 font-mono text-[0.62rem] uppercase tracking-[0.12em] text-faint transition-colors hover:text-gold"
                  >
                    {pillar.link}
                    <ArrowUpRight className="h-3 w-3 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </a>
                </div>
              </SpotlightCard>
            </motion.div>
          ))}
        </div>

        <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-4 w-4 shrink-0 text-cyber" />
            <p className="text-[0.78rem] leading-relaxed text-muted">
              <span className="text-ivory">Zero-knowledge, auditable.</span> Shield publishes its
              circuit hashes and association-set roots so withdrawals can be re-verified without
              trusting the relayer.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3 font-mono text-[0.58rem] text-faint">
            <span className="inline-flex items-center gap-1">
              <KeyRound className="h-3 w-3" /> circuit 0x41…9ad
            </span>
            <span className="inline-flex items-center gap-1">
              <Scale className="h-3 w-3" /> MIT
            </span>
          </div>
        </div>

        <p className="mt-3 text-center font-mono text-[0.55rem] leading-relaxed text-faint/70">
          Demonstration build. Audit partners, token figures and volumes are illustrative, not
          claims about deployed systems.
        </p>
      </div>
    </section>
  );
}
