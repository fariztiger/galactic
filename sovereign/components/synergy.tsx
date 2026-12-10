"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Key, Link2, ShieldCheck, Wallet } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { APPS, SYNERGY_STEPS } from "@/lib/data";
import { Eyebrow, cn } from "./ui";

const EASE = [0.16, 1, 0.3, 1] as const;
const NODE_KEYS = ["signal", "predict", "shield", "guild"] as const;

export function Synergy() {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const stepRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const nodes = stepRefs.current.filter((node): node is HTMLDivElement => Boolean(node));
    if (nodes.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const index = Number((entry.target as HTMLElement).dataset.index ?? "0");
          setActive(index);
        }
      },
      { rootMargin: "-48% 0px -46% 0px", threshold: 0 },
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  const activeStep = SYNERGY_STEPS[active] ?? SYNERGY_STEPS[0];
  const highlighted = new Set<string>(activeStep.nodes);

  return (
    <section id="security" className="relative scroll-mt-28 px-5 py-16 sm:py-20">
      <div className="mx-auto max-w-[1180px]">
        <div className="max-w-2xl">
          <Eyebrow tone="cyan">Cross-app architecture</Eyebrow>
          <h2 className="mt-4 text-balance text-3xl font-semibold tracking-[-0.03em] text-ivory sm:text-4xl">
            One connection. Three guarantees.
          </h2>
          <p className="mt-4 max-w-xl text-[0.975rem] leading-relaxed text-muted">
            The suite is not four tabs with shared branding. A single session moves context between
            apps — and every hop is verified before a signature is asked for.
          </p>
        </div>

        <div className="mt-12 grid gap-10 lg:grid-cols-[1fr_1fr] lg:gap-16">
          {/* Sticky diagram */}
          <div className="lg:sticky lg:top-28 lg:self-start">
            <div className="panel inner-edge relative overflow-hidden rounded-[26px] p-5 sm:p-7">
              <div className="flex items-center justify-between">
                <span className="mono-label">Session graph</span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[0.58rem] text-cyber">
                  <span className="h-1 w-1 rounded-full bg-cyber" /> verified
                </span>
              </div>

              {/* Hub */}
              <div className="relative z-10 mx-auto mt-6 w-full max-w-[300px]">
                <motion.div
                  animate={
                    reduced
                      ? undefined
                      : {
                          boxShadow: highlighted.has("wallet")
                            ? "0 0 0 1px rgba(234,179,8,0.45), 0 18px 50px -22px rgba(234,179,8,0.6)"
                            : "0 0 0 1px rgba(255,255,255,0.08), 0 18px 50px -30px rgba(0,0,0,0.9)",
                        }
                  }
                  transition={{ duration: 0.5, ease: EASE }}
                  className="rounded-2xl border border-white/10 bg-[#0B0E13]/90 p-3.5 backdrop-blur"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-gold/30 bg-gold/10 text-gold">
                      <Wallet className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[0.8rem] text-ivory">Session wallet</span>
                        <span className="rounded border border-cyber/25 bg-cyber/10 px-1 py-px font-mono text-[0.5rem] uppercase tracking-wider text-cyber">
                          scoped
                        </span>
                      </div>
                      <div className="truncate font-mono text-[0.58rem] text-faint">
                        7xKX…sGAsU · expires in 23h
                      </div>
                    </div>
                    <Key className="ml-auto h-3.5 w-3.5 shrink-0 text-faint" />
                  </div>
                  <div className="mt-2.5 flex items-center gap-1.5 border-t border-white/[0.06] pt-2 font-mono text-[0.52rem] text-faint">
                    <ShieldCheck className="h-2.5 w-2.5 text-cyber" />
                    PQ recovery key armed · Falcon-512
                  </div>
                </motion.div>
              </div>

              {/* Connectors */}
              <svg
                aria-hidden
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-x-0 top-[38%] h-[44%] w-full opacity-80"
              >
                {NODE_KEYS.map((key, index) => {
                  const targetX = index % 2 === 0 ? 27 : 73;
                  const targetY = index < 2 ? 22 : 86;
                  const on = highlighted.has(key);
                  return (
                    <motion.path
                      key={key}
                      d={`M 50 0 C 50 ${targetY * 0.35}, ${targetX} ${targetY * 0.3}, ${targetX} ${targetY}`}
                      fill="none"
                      stroke={on ? "rgba(234,179,8,0.75)" : "rgba(255,255,255,0.12)"}
                      strokeWidth="1"
                      vectorEffect="non-scaling-stroke"
                      strokeDasharray={on ? "3 3" : "0"}
                      animate={
                        on && !reduced
                          ? { strokeDashoffset: [0, -12] }
                          : { strokeDashoffset: 0 }
                      }
                      transition={
                        on && !reduced
                          ? { duration: 1.6, repeat: Infinity, ease: "linear" }
                          : { duration: 0.4 }
                      }
                    />
                  );
                })}
              </svg>

              {/* App nodes */}
              <div className="relative z-10 mt-10 grid grid-cols-2 gap-2.5">
                {NODE_KEYS.map((key) => {
                  const app = APPS.find((entry) => entry.key === key)!;
                  const Icon = app.icon;
                  const on = highlighted.has(key);
                  return (
                    <motion.div
                      key={key}
                      animate={
                        reduced
                          ? undefined
                          : {
                              borderColor: on ? "rgba(234,179,8,0.42)" : "rgba(255,255,255,0.08)",
                              backgroundColor: on
                                ? "rgba(234,179,8,0.07)"
                                : "rgba(255,255,255,0.02)",
                            }
                      }
                      transition={{ duration: 0.45, ease: EASE }}
                      className="rounded-xl border px-2.5 py-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <Icon className={cn("h-3 w-3", on ? "text-gold" : "text-faint")} />
                        <span className="truncate font-mono text-[0.62rem] text-ivory">
                          {app.name}
                        </span>
                        {on ? <Check className="ml-auto h-2.5 w-2.5 text-cyber" /> : null}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[0.5rem] text-faint">
                        {app.role}
                      </div>
                    </motion.div>
                  );
                })}
              </div>

              <div className="mt-4 flex items-center gap-2 border-t border-white/[0.06] pt-3">
                {SYNERGY_STEPS.map((step, index) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setActive(index)}
                    aria-label={`Step ${step.step}: ${step.title}`}
                    aria-current={index === active}
                    className={cn(
                      "h-1 flex-1 rounded-full transition-colors duration-500",
                      index === active ? "bg-gold" : "bg-white/10 hover:bg-white/25",
                    )}
                  />
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-[0.55rem] text-faint">
                <span>
                  step {activeStep.step} / 03
                </span>
                <span className="inline-flex items-center gap-1">
                  <Link2 className="h-2.5 w-2.5" /> 4 apps · 1 session
                </span>
              </div>
            </div>
          </div>

          {/* Steps */}
          <div className="relative">
            <div
              aria-hidden
              className="absolute left-[19px] top-4 bottom-4 hidden w-px bg-gradient-to-b from-white/15 via-white/10 to-transparent sm:block"
            />
            <div className="space-y-6 sm:space-y-10">
              {SYNERGY_STEPS.map((step, index) => {
                const on = index === active;
                return (
                  <div
                    key={step.id}
                    data-index={index}
                    ref={(node) => {
                      stepRefs.current[index] = node;
                    }}
                    className="relative scroll-mt-32 sm:pl-14"
                  >
                    <span
                      className={cn(
                        "absolute left-0 top-1 hidden h-10 w-10 items-center justify-center rounded-full border font-mono text-[0.7rem] transition-all duration-500 ease-sig sm:flex",
                        on
                          ? "border-gold/45 bg-gold/12 text-gold shadow-[0_0_0_6px_rgba(234,179,8,0.05)]"
                          : "border-white/10 bg-[#0A0C10] text-faint",
                      )}
                    >
                      {step.step}
                    </span>
                    <motion.div
                      animate={
                        reduced
                          ? undefined
                          : { opacity: on ? 1 : 0.55, y: on ? 0 : 4 }
                      }
                      transition={{ duration: 0.5, ease: EASE }}
                      className={cn(
                        "rounded-2xl border p-5 transition-colors duration-500 sm:p-6",
                        on
                          ? "border-white/[0.12] bg-white/[0.035]"
                          : "border-white/[0.06] bg-transparent",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[0.6rem] tracking-[0.14em] uppercase text-gold sm:hidden">
                          {step.step}
                        </span>
                        <h3 className="text-[1.15rem] font-medium text-ivory">{step.title}</h3>
                      </div>
                      <p className="mt-2.5 text-[0.9rem] leading-relaxed text-muted">{step.body}</p>
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {step.nodes.map((node) => (
                          <span
                            key={node}
                            className={cn(
                              "rounded-full border px-2 py-0.5 font-mono text-[0.55rem] transition-colors duration-500",
                              node === "wallet"
                                ? "border-gold/30 bg-gold/[0.07] text-gold"
                                : "border-white/10 bg-white/[0.03] text-muted",
                            )}
                          >
                            {node === "wallet"
                              ? "wallet"
                              : APPS.find((app) => app.key === node)?.name.toLowerCase()}
                          </span>
                        ))}
                      </div>
                    </motion.div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
