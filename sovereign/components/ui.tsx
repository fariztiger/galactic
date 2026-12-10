"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ArrowUpRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/* -------------------------------------------------------------------------- */
/* Brand                                                                       */
/* -------------------------------------------------------------------------- */

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 32 32" aria-hidden className="h-7 w-7">
        <defs>
          <linearGradient id="logo-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FDE68A" />
            <stop offset="0.5" stopColor="#EAB308" />
            <stop offset="1" stopColor="#F59E0B" />
          </linearGradient>
        </defs>
        <path
          d="M16 3.6 27.2 10v12L16 28.4 4.8 22V10Z"
          fill="none"
          stroke="url(#logo-gold)"
          strokeWidth="1.2"
        />
        <path d="M16 9.8 22 13.3v7L16 23.8 10 20.3v-7Z" fill="url(#logo-gold)" opacity="0.9" />
      </svg>
      <span className="font-mono text-[0.78rem] font-medium tracking-[0.34em] text-ivory">
        SOVEREIGN
      </span>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Type                                                                        */
/* -------------------------------------------------------------------------- */

export function Eyebrow({
  children,
  tone = "gold",
  className,
}: {
  children: ReactNode;
  tone?: "gold" | "cyan" | "muted";
  className?: string;
}) {
  const dot =
    tone === "cyan" ? "bg-cyber" : tone === "muted" ? "bg-white/30" : "bg-gold";
  return (
    <span className={cn("mono-label inline-flex items-center gap-2", className)}>
      <span className={cn("h-1 w-1 rounded-full", dot)} />
      {children}
    </span>
  );
}

export function SectionHead({
  eyebrow,
  title,
  lede,
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  lede?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("max-w-2xl", className)}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <motion.h2
        initial={{ opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        className="mt-4 text-balance text-3xl font-semibold tracking-[-0.03em] text-ivory sm:text-4xl"
      >
        {title}
      </motion.h2>
      {lede ? (
        <motion.p
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="mt-4 max-w-xl text-[0.975rem] leading-relaxed text-muted"
        >
          {lede}
        </motion.p>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Controls                                                                    */
/* -------------------------------------------------------------------------- */

export function Button({
  href,
  children,
  variant = "primary",
  size = "md",
  className,
  external,
  onClick,
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "ghost" | "quiet";
  size?: "md" | "sm";
  className?: string;
  external?: boolean;
  onClick?: () => void;
}) {
  const base =
    "group relative inline-flex items-center justify-center gap-2 rounded-full font-medium transition-all duration-500 ease-sig will-change-transform";
  const sizes = size === "sm" ? "px-4 py-2 text-[0.8rem]" : "px-5 py-3 text-[0.9rem]";
  const variants = {
    primary:
      "bg-gradient-to-b from-gold to-amber text-black shadow-[0_10px_34px_-12px_rgba(234,179,8,0.6)] hover:shadow-[0_16px_44px_-10px_rgba(234,179,8,0.75)] hover:-translate-y-px",
    ghost:
      "border border-white/12 bg-white/[0.02] text-ivory hover:border-gold/40 hover:bg-white/[0.045] hover:-translate-y-px",
    quiet:
      "text-muted hover:text-ivory",
  } as const;

  const content = (
    <>
      <span className="relative z-10">{children}</span>
      {external ? (
        <ArrowUpRight
          className="relative z-10 h-3.5 w-3.5 transition-transform duration-500 ease-sig group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          aria-hidden
        />
      ) : null}
    </>
  );

  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        onClick={onClick}
        className={cn(base, sizes, variants[variant], className)}
      >
        {content}
      </a>
    );
  }

  return (
    <Link href={href} onClick={onClick} className={cn(base, sizes, variants[variant], className)}>
      {content}
    </Link>
  );
}

export function Pill({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "gold" | "cyan";
  className?: string;
}) {
  const tones = {
    neutral: "border-white/10 bg-white/[0.03] text-muted",
    gold: "border-gold/30 bg-gold/10 text-gold",
    cyan: "border-cyber/30 bg-cyber/10 text-cyber",
  } as const;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[0.66rem] tracking-[0.12em] uppercase",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function LiveDot({ children }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="relative flex h-1.5 w-1.5">
        <span className="live-ring absolute inset-0 rounded-full bg-cyber" />
        <span className="relative h-1.5 w-1.5 rounded-full bg-cyber" />
      </span>
      {children ? (
        <span className="font-mono text-[0.66rem] tracking-[0.14em] uppercase text-cyber/90">
          {children}
        </span>
      ) : null}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Spotlight surface                                                          */
/* -------------------------------------------------------------------------- */

export function SpotlightCard({
  children,
  className,
  active,
}: {
  children: ReactNode;
  className?: string;
  active?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  function handlePointer(event: PointerEvent<HTMLDivElement>) {
    const node = ref.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    node.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    node.style.setProperty("--my", `${event.clientY - rect.top}px`);
  }

  return (
    <div
      ref={ref}
      onPointerMove={handlePointer}
      data-active={active ? "true" : undefined}
      className={cn(
        "spotlight panel inner-edge rounded-[22px] transition-colors duration-500 ease-sig",
        className,
      )}
    >
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Numbers                                                                     */
/* -------------------------------------------------------------------------- */

export function CountUp({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  duration = 1600,
  className,
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? value : 0);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    if (reduced) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      // easeOutExpo — fast arrival, long settle
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      setShown(value * eased);
      if (progress < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, [value, duration, reduced]);

  const formatted = useMemo(
    () =>
      shown.toLocaleString("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }),
    [shown, decimals],
  );

  return (
    <span className={cn("tnum", className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Sparkline                                                                   */
/* -------------------------------------------------------------------------- */

function buildGeometry(values: number[], width = 100, height = 36, pad = 3) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values.map((value, index) => ({
    x: (index / Math.max(1, values.length - 1)) * width,
    y: height - pad - ((value - min) / span) * (height - pad * 2),
    value,
  }));
  const line = points
    .map((point, index) => {
      if (index === 0) return `M ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
      const previous = points[index - 1]!;
      const midX = (previous.x + point.x) / 2;
      return `C ${midX.toFixed(2)} ${previous.y.toFixed(2)} ${midX.toFixed(2)} ${point.y.toFixed(2)} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
    })
    .join(" ");
  const area = `${line} L ${width} ${height} L 0 ${height} Z`;
  return { points, line, area, min, max };
}

export function Sparkline({
  values,
  className,
  tone = "gold",
  format,
  showTooltip = true,
  height = 36,
}: {
  values: readonly number[];
  className?: string;
  tone?: "gold" | "cyan";
  format?: (value: number) => string;
  showTooltip?: boolean;
  height?: number;
}) {
  const data = useMemo(() => Array.from(values), [values]);
  const geometry = useMemo(() => buildGeometry(data, 100, height), [data, height]);
  const [hover, setHover] = useState<number | null>(null);
  const reduced = useReducedMotion();
  const stroke = tone === "cyan" ? "#10B981" : "#EAB308";
  const gradientId = tone === "cyan" ? "spark-cyan" : "spark-gold";

  const active = hover === null ? null : geometry.points[hover] ?? null;

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    if (!showTooltip) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    setHover(Math.round(ratio * (data.length - 1)));
  }

  return (
    <div
      className={cn("relative", className)}
      onPointerMove={handleMove}
      onPointerLeave={() => setHover(null)}
    >
      <svg
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
        aria-hidden
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={stroke} stopOpacity="0.22" />
            <stop offset="1" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={geometry.area} fill={`url(#${gradientId})`} />
        <motion.path
          d={geometry.line}
          fill="none"
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
          whileInView={reduced ? undefined : { pathLength: 1, opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
        />
        {active ? (
          <>
            <line
              x1={active.x}
              x2={active.x}
              y1={0}
              y2={height}
              stroke="rgba(255,255,255,0.18)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={active.x} cy={active.y} r="2.4" fill={stroke} />
          </>
        ) : null}
      </svg>

      {active && showTooltip ? (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-md border border-white/10 bg-black/85 px-2 py-1 font-mono text-[0.63rem] text-ivory shadow-lg backdrop-blur"
          style={{
            left: `${active.x}%`,
            top: -6,
            transform: `translate(-50%, -100%)`,
          }}
        >
          {format ? format(active.value) : active.value.toFixed(1)}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Risk gauge                                                                  */
/* -------------------------------------------------------------------------- */

export function Gauge({
  score,
  size = 168,
  label,
  caption,
}: {
  score: number;
  size?: number;
  label: string;
  caption?: string;
}) {
  const reduced = useReducedMotion();
  const [progress, setProgress] = useState(reduced ? score : 0);
  const arcLength = Math.PI * 52; // r = 52, semicircle

  useEffect(() => {
    if (reduced) {
      setProgress(score);
      return;
    }
    const timer = window.setTimeout(() => setProgress(score), 220);
    return () => window.clearTimeout(timer);
  }, [score, reduced]);

  const offset = arcLength * (1 - progress / 100);

  return (
    <div className="relative flex flex-col items-center" style={{ width: size }}>
      <svg viewBox="0 0 120 70" className="w-full" aria-hidden>
        <defs>
          <linearGradient id="gauge-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#10B981" />
            <stop offset="0.7" stopColor="#34D399" />
            <stop offset="1" stopColor="#EAB308" />
          </linearGradient>
        </defs>
        <path
          d="M 8 62 A 52 52 0 0 1 112 62"
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M 8 62 A 52 52 0 0 1 112 62"
          fill="none"
          stroke="url(#gauge-grad)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={arcLength}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 1.6s cubic-bezier(0.16,1,0.3,1)" }}
        />
      </svg>
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">
        <span className="tnum font-mono text-3xl font-medium text-ivory">
          {Math.round(progress)}
          <span className="text-base text-faint">/100</span>
        </span>
        <span className="mt-0.5 font-mono text-[0.62rem] tracking-[0.18em] uppercase text-cyber">
          {label}
        </span>
      </div>
      {caption ? (
        <p className="mt-4 text-center text-[0.7rem] leading-relaxed text-faint">{caption}</p>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Misc                                                                        */
/* -------------------------------------------------------------------------- */

export function Stat({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="mono-label truncate">{label}</div>
      <div className="tnum mt-1 truncate font-mono text-[0.95rem] text-ivory">{value}</div>
      {hint ? <div className="mt-0.5 truncate text-[0.7rem] text-faint">{hint}</div> : null}
    </div>
  );
}

export function Hairline({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div className={cn("rule-x", className)} style={style} />;
}
