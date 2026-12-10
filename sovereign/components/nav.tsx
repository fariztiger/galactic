"use client";

import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { BRAND } from "@/lib/data";
import { Button, Logo, cn } from "./ui";

const LINKS = [
  { label: "Ecosystem", href: "#ecosystem" },
  { label: "Security", href: "#security" },
  { label: "Token Utility", href: "#utility" },
  { label: "Docs", href: "#docs" },
];

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string>("");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const sections = LINKS.map((link) => document.querySelector(link.href)).filter(
      (node): node is Element => Boolean(node),
    );
    if (sections.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(`#${entry.target.id}`);
        }
      },
      { rootMargin: "-45% 0px -50% 0px", threshold: 0 },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  return (
    <header className="fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-3 sm:pt-4">
      <motion.div
        initial={{ y: -18, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
        className={cn(
          "w-full max-w-[1180px] rounded-full border transition-all duration-500 ease-sig",
          scrolled
            ? "border-white/10 bg-[#080A0D]/85 shadow-[0_18px_50px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl"
            : "border-white/[0.06] bg-[#0B0D11]/45 backdrop-blur-md",
        )}
      >
        <div className="flex items-center gap-3 px-3 py-2 sm:px-4">
          <a href="#top" className="shrink-0 rounded-full px-1 py-1" aria-label={`${BRAND.name} home`}>
            <Logo />
          </a>

          <nav className="ml-2 hidden items-center gap-1 lg:flex" aria-label="Sections">
            {LINKS.map((link) => {
              const isActive = active === link.href;
              return (
                <a
                  key={link.href}
                  href={link.href}
                  className={cn(
                    "relative rounded-full px-3.5 py-2 text-[0.82rem] transition-colors duration-300",
                    isActive ? "text-ivory" : "text-muted hover:text-ivory",
                  )}
                >
                  {isActive ? (
                    <motion.span
                      layoutId="nav-active"
                      className="absolute inset-0 rounded-full bg-white/[0.06] ring-1 ring-inset ring-white/10"
                      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    />
                  ) : null}
                  <span className="relative">{link.label}</span>
                </a>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full border border-cyber/20 bg-cyber/[0.07] px-3 py-1.5 md:inline-flex">
              <span className="relative flex h-1.5 w-1.5">
                <span className="live-ring absolute inset-0 rounded-full bg-cyber" />
                <span className="relative h-1.5 w-1.5 rounded-full bg-cyber" />
              </span>
              <span className="font-mono text-[0.64rem] tracking-[0.12em] uppercase text-cyber/90">
                All systems operational
              </span>
            </span>

            <Button href="#ecosystem" size="sm" className="hidden sm:inline-flex">
              Launch Suite
            </Button>

            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-label={open ? "Close menu" : "Open menu"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-ivory lg:hidden"
            >
              {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {open ? (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden lg:hidden"
            >
              <div className="flex flex-col gap-1 border-t border-white/[0.06] px-3 py-3">
                {LINKS.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={() => setOpen(false)}
                    className="rounded-xl px-3 py-2.5 text-sm text-muted transition-colors hover:bg-white/[0.04] hover:text-ivory"
                  >
                    {link.label}
                  </a>
                ))}
                <div className="mt-2 flex items-center justify-between gap-2 px-1">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-cyber" />
                    <span className="font-mono text-[0.62rem] tracking-[0.12em] uppercase text-cyber/90">
                      All systems operational
                    </span>
                  </span>
                  <Button href="#ecosystem" size="sm" onClick={() => setOpen(false)}>
                    Launch
                  </Button>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </header>
  );
}
