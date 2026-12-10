"use client";

import { ArrowUp, ArrowUpRight } from "lucide-react";
import { motion } from "motion/react";
import { APPS, BRAND } from "@/lib/data";
import { Eyebrow, Logo } from "./ui";

const EASE = [0.16, 1, 0.3, 1] as const;

/* Brand marks as inline paths — lucide dropped brand glyphs in v1. */
function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-2.91-.88-2.91-2.79 0-.55.2-1 .52-1.35-.05-.13-.23-.65.05-1.35 0 0 .43-.14 1.41.52a5.4 5.4 0 0 1 2.88 0c.98-.66 1.41-.52 1.41-.52.28.7.1 1.22.05 1.35.32.35.52.8.52 1.35 0 1.92-1.14 2.59-2.92 2.79.29.25.55.73.55 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A7.99 7.99 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

function XMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
      <path d="M12.6 1.5h2.3l-5 5.7 5.9 7.3h-4.6L7.6 9.9l-4.1 4.6H1.2l5.4-6.1L1 1.5h4.7l3.2 4.2 3.7-4.2Zm-.8 11.6h1.3L4.6 2.8H3.2l8.6 10.3Z" />
    </svg>
  );
}

function DiscordMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
      <path d="M13.5 3.4A12 12 0 0 0 10.6 2.5l-.2.4a9 9 0 0 1 2.3.9 8.8 8.8 0 0 0-7.4 0 9 9 0 0 1 2.3-.9l-.2-.4a12 12 0 0 0-2.9.9C2.1 6.2 1.5 8.9 1.8 11.6a12 12 0 0 0 3.5 1.8l.4-.7c-.6-.2-1.1-.5-1.6-.9l.4-.3a8.6 8.6 0 0 0 7 0l.4.3c-.5.4-1 .7-1.6.9l.4.7a12 12 0 0 0 3.5-1.8c.4-3.1-.6-5.8-1.7-8.2ZM5.8 10c-.6 0-1.1-.6-1.1-1.3s.5-1.3 1.1-1.3c.6 0 1.1.6 1.1 1.3S6.4 10 5.8 10Zm4.4 0c-.6 0-1.1-.6-1.1-1.3s.5-1.3 1.1-1.3c.6 0 1.1.6 1.1 1.3S10.8 10 10.2 10Z" />
    </svg>
  );
}

const COLUMNS = [
  {
    title: "Apps",
    links: APPS.map((app) => ({ label: app.name, href: app.href, external: true })),
  },
  {
    title: "Developers",
    links: [
      { label: "Documentation", href: "#docs", external: false },
      { label: "TypeScript SDK", href: "#docs", external: false },
      { label: "RPC endpoints", href: "#docs", external: false },
      { label: "Status", href: "#docs", external: false },
    ],
  },
  {
    title: "Security",
    links: [
      { label: "Audit reports", href: "#docs", external: false },
      { label: "Bug bounty", href: "#docs", external: false },
      { label: "Privacy pools", href: "#security", external: false },
      { label: "PQ recovery keys", href: "#security", external: false },
    ],
  },
  {
    title: "Community",
    links: [
      { label: "GitHub", href: "https://github.com/fariztiger", external: true },
      { label: "X / Twitter", href: "https://x.com", external: true },
      { label: "Discord", href: "#docs", external: false },
      { label: "Blog", href: "#docs", external: false },
    ],
  },
] as const;

export function Footer() {
  return (
    <>
      {/* Final CTA */}
      <section id="docs" className="relative scroll-mt-28 px-5 pb-20 pt-8">
        <div className="mx-auto max-w-[1180px]">
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.9, ease: EASE }}
            className="relative overflow-hidden rounded-[28px] border border-white/[0.09] bg-[#0B0D11]/80 px-6 py-14 text-center backdrop-blur-xl sm:px-12 sm:py-20"
          >
            <div aria-hidden className="pointer-events-none absolute inset-0">
              <div className="absolute left-1/2 top-0 h-[320px] w-[720px] -translate-x-1/2 -translate-y-1/3 rounded-full bg-gold/[0.13] blur-[110px]" />
              <div className="absolute inset-x-10 bottom-0 h-px bg-gradient-to-r from-transparent via-gold/40 to-transparent" />
              <div className="grid-fade absolute inset-0 opacity-40" />
            </div>

            <div className="relative">
              <Eyebrow className="justify-center">Start now</Eyebrow>
              <h2 className="mx-auto mt-5 max-w-[22ch] text-balance text-3xl font-semibold tracking-[-0.03em] text-ivory sm:text-[2.9rem] sm:leading-[1.05]">
                Four apps. One key. Nothing to migrate.
              </h2>
              <p className="mx-auto mt-4 max-w-[46ch] text-[0.95rem] leading-relaxed text-muted">
                Connect a wallet and the suite opens with your existing positions, risk profile and
                tier already loaded. No email, no custody, no seed phrase.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <a
                  href="#top"
                  className="group inline-flex items-center gap-2 rounded-full bg-gradient-to-b from-gold to-amber px-6 py-3.5 text-[0.92rem] font-medium text-black shadow-[0_16px_46px_-16px_rgba(234,179,8,0.7)] transition-all duration-500 ease-sig hover:-translate-y-0.5"
                >
                  Launch App Suite
                  <ArrowUpRight className="h-4 w-4 transition-transform duration-500 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
                <a
                  href="https://github.com/fariztiger"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.025] px-5 py-3.5 text-[0.92rem] text-ivory transition-colors duration-500 hover:border-gold/35 hover:bg-white/[0.05]"
                >
                  <GithubMark className="h-4 w-4 text-muted" />
                  Read the source
                </a>
              </div>
              <div className="mt-6 flex items-center justify-center gap-4 font-mono text-[0.58rem] text-faint">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1 w-1 rounded-full bg-cyber" /> Solana mainnet
                </span>
                <span className="text-white/15">·</span>
                <span>wallet-standard</span>
                <span className="text-white/15">·</span>
                <span>no KYC to read, only to off-ramp</span>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative border-t border-white/[0.06] px-5 pb-10 pt-14">
        <div className="mx-auto max-w-[1180px]">
          <div className="grid gap-10 md:grid-cols-[1.3fr_repeat(4,minmax(0,1fr))]">
            <div>
              <Logo />
              <p className="mt-4 max-w-[30ch] text-[0.8rem] leading-relaxed text-muted">
                {BRAND.tagline}
              </p>
              <div className="mt-5 flex items-center gap-2">
                {[
                  { icon: GithubMark, label: "GitHub", href: "https://github.com/fariztiger" },
                  { icon: XMark, label: "X", href: "https://x.com" },
                  { icon: DiscordMark, label: "Discord", href: "#docs" },
                ].map((social) => (
                  <a
                    key={social.label}
                    href={social.href}
                    aria-label={social.label}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.02] text-faint transition-colors duration-300 hover:border-gold/35 hover:text-gold"
                  >
                    <social.icon className="h-3.5 w-3.5" />
                  </a>
                ))}
              </div>
            </div>

            {COLUMNS.map((column) => (
              <div key={column.title}>
                <div className="font-mono text-[0.58rem] uppercase tracking-[0.16em] text-faint">
                  {column.title}
                </div>
                <ul className="mt-3.5 space-y-2">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        {...(link.external
                          ? { target: "_blank", rel: "noreferrer noopener" }
                          : {})}
                        className="group inline-flex items-center gap-1 text-[0.8rem] text-muted transition-colors duration-300 hover:text-ivory"
                      >
                        {link.label}
                        {link.external ? (
                          <ArrowUpRight className="h-2.5 w-2.5 opacity-0 transition-opacity group-hover:opacity-100" />
                        ) : null}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/[0.06] pt-6 sm:flex-row">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-[0.58rem] text-faint">
              <span>© 2026 {BRAND.name} Labs</span>
              <span className="text-white/15">·</span>
              <span>MIT licensed</span>
              <span className="text-white/15">·</span>
              <span>not audited · demonstration build</span>
            </div>
            <a
              href="#top"
              className="group inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 font-mono text-[0.58rem] text-muted transition-colors hover:border-gold/35 hover:text-gold"
            >
              Back to top
              <ArrowUp className="h-3 w-3 transition-transform duration-300 group-hover:-translate-y-0.5" />
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
