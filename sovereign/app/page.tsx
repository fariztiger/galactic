import { Nav } from "@/components/nav";
import { Hero } from "@/components/hero";
import { Bento } from "@/components/bento";
import { Synergy } from "@/components/synergy";
import { Trust } from "@/components/trust";
import { Footer } from "@/components/footer";

const STACK = [
  "pm-AMM",
  "Anchor 1.0",
  "SVM",
  "Falcon-512",
  "Association sets",
  "Keccak syscall",
  "Wallet Standard",
];

export default function Page() {
  return (
    <>
      <Nav />
      <main>
        <Hero />

        {/* Stack strip: quiet proof that the claims sit on real primitives. */}
        <div className="relative overflow-hidden border-y border-white/[0.05] bg-white/[0.012] py-3">
          <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-6 gap-y-2 px-5">
            <span className="mono-label shrink-0 text-[0.55rem]">Built on</span>
            {STACK.map((item) => (
              <span
                key={item}
                className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-faint"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <Bento />
        <Synergy />
        <Trust />
      </main>
      <Footer />
    </>
  );
}
