import { Badge } from '../components/ui';
import { PROGRAM_ID } from '../lib/protocol';
import { MAX_SLOTS } from '../lib/registry';

export function SpecScreen() {
  return (
    <>
      <div className="banner">
        <div className="banner-text">
          <div className="banner-title">Specification and threat model</div>
          <div className="banner-sub">
            Written so that a reviewer can disagree with it. Every claim below is either enforced by
            code in this repository or marked as a limitation.
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">lifeline protocol v1</span>
          <div className="grow" />
          <Badge tone="violet">devnet rehearsal</Badge>
        </div>
        <div className="panel-body doc">
          <h3>1 · The problem is that public keys are public</h3>
          <p>
            Solana accounts are controlled by Ed25519 keys. Verifying a signature needs the public
            key, and the public key is written into account metadata and every transaction that ever
            touched the account. It cannot be rotated the way a password can, and it is not secret.
          </p>
          <p>
            A sufficiently large quantum computer running Shor’s algorithm recovers the private key
            from that public key. After that, the attacker signs anything they like, for as long as
            the network keeps accepting Ed25519 — and the account holder has no second factor,
            because the account only ever checked one signature.
          </p>
          <p>
            The Solana Foundation’s plan is to let holders pre-register post-quantum recovery keys,
            so that when a scheme is withdrawn the network can move to a key the holder still
            controls. That native program is targeted for <strong>Q1 2027</strong>. Lifeline is the
            user-facing half of that plan, available now, so that the habit exists before the
            deadline does.
          </p>

          <h3>2 · What Lifeline does</h3>
          <ul>
            <li>
              <strong>Registers a quantum-safe key</strong> against an existing account without
              changing its address, by dual-signing a canonical message with the current Ed25519
              authority and the new post-quantum key.
            </li>
            <li>
              <strong>Supports all three schemes named in the plan</strong> — Falcon-512, ML-DSA-44,
              and SLH-DSA-128s — with real key generation, signing and verification in the browser.
            </li>
            <li>
              <strong>Models the withdrawal</strong>: flip a scheme to “withdrawn” and every
              operation that depends on it stops being accepted, including the account’s own
              authority.
            </li>
            <li>
              <strong>Recovers the account</strong> using a surviving slot, rotating the authority to
              a freshly generated key, and consuming the slot so a stolen key is not a permanent
              backdoor.
            </li>
            <li>
              <strong>Shows the cost</strong>: real serialized sizes against the 1,232 B legacy and
              4,096 B transaction-v1 ceilings, plus the rent-exempt deposit for the registry account.
            </li>
          </ul>

          <h3>3 · The rules</h3>
          <p>
            The verifier runs {`ten`} checks; each exists because a specific attack works without it.
            This is the contract the native program has to satisfy.
          </p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <span className="panel-title">Rule set</span>
          <div className="grow" />
          <span className="tiny mono dim">program {PROGRAM_ID.slice(0, 8)}…</span>
        </div>
        <div className="panel-body tight">
          <table className="table">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Enforced when</th>
                <th>Attack it stops</th>
              </tr>
            </thead>
            <tbody>
              {[
                ['Domain separation', 'always', 'Replaying a registration signature as a recovery signature, or on another cluster.'],
                ['Authority signed', 'register', 'Opening a slot against an account you do not control.'],
                ['Scheme accepted', 'always', 'Registering into a scheme the network has already withdrawn — dead on arrival.'],
                ['Proof of possession', 'register', 'Squatting a slot with a stranger’s public key, or a key you do not hold.'],
                ['Key binding', 'register', 'Swapping the committed key for a different one the signature does not cover.'],
                ['Freshness / expiry', 'always', 'Holding a signed registration or recovery and submitting it months later.'],
                ['No duplicate slot', 'register', 'Evicting a good backup key with a single compromised signature.'],
                ['Slot active', 'recover', 'Reusing a consumed key, which would leave a permanent recovery backdoor.'],
                ['Nonce unused', 'recover', 'Replaying a recovery transaction, which any fee payer may submit.'],
                ['New authority valid', 'recover', 'Burning the account by rotating to itself or to a malformed key.'],
                ['Guarded signature', 'recover, classical alive', 'Taking an account with only the PQ secret while classical signing still works.'],
              ].map(([rule, when, attack]) => (
                <tr key={rule as string}>
                  <td style={{ color: 'var(--text)' }}>{rule as string}</td>
                  <td className="mono tiny">{when as string}</td>
                  <td className="tiny">{attack as string}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-body doc">
          <h3>4 · Two modes, and why the difference matters</h3>
          <p>
            While Ed25519 still works, a recovery requires <strong>both</strong> signatures. That
            closes the obvious hole in every “add a backup key” design: stealing the backup key
            alone should not be enough to take an account whose normal key is still secure.
          </p>
          <p>
            Once the network withdraws Ed25519, requiring a classical signature would make every
            account unrecoverable by construction. So the requirement is dropped — and the PQ
            signature becomes the sole proof. This is precisely the transition described in the
            plan, and the drill exists to make it concrete rather than rhetorical.
          </p>

          <h3>5 · Threat model</h3>
          <p><strong>Assumed:</strong></p>
          <ul>
            <li>An attacker can forge Ed25519 signatures.</li>
            <li>An attacker can read every byte of on-chain state.</li>
            <li>At least one registered PQ scheme remains sound.</li>
          </ul>
          <p><strong>Not assumed:</strong></p>
          <ul>
            <li>That any particular PQ scheme survives. SIKE and Rainbow were removed from NIST’s process
              after years of study; a scheme can fail late. That is why the coverage score asks for
              two independent <em>families</em>, not two scheme names — Falcon and ML-DSA are both
              lattices and would fall together.</li>
            <li>That registration happens after the break. It cannot: the authorisation for
              registering a key is a classical signature.</li>
          </ul>
          <p><strong>Out of scope, stated plainly:</strong></p>
          <ul>
            <li>Device compromise: whoever reads the PQ secret can use it. Hardware custody is the
              answer and is not built here.</li>
            <li>Post-break migration of accounts that never registered. That needs Ed25519-PoKoS — a
              zero-knowledge proof of ownership of seed-derived keys — which is a different and
              larger primitive, and the reason Anza’s ed25519-pokos exists.</li>
            <li>Consensus. Quantumglow replaces BLS12-381 in validator voting; that is a protocol
              change, not an application one.</li>
            <li>Audited cryptography. The primitives are from <span className="mono">@noble/post-quantum</span>;
              the composition and this code have not been audited, and should not protect real funds
              yet.</li>
          </ul>

          <h3>6 · Alignment with the published plan</h3>
          <ul>
            <li>
              <strong>Recovery-key native program (Q1 2027).</strong> This repository is the client
              half plus an executable rule set. The wire format and account layout here are a
              proposal the program could adopt; they are fixed-offset and byte-exact so a reviewer
              can check them by hand.
            </li>
            <li>
              <strong>Transaction v1, 4,096 B.</strong> Measured, not assumed: Falcon-512 and
              ML-DSA-44 registrations need v1 and fit; SLH-DSA-128s does not fit even then.
            </li>
            <li>
              <strong>SIMD-0579 Keccak-p1600.</strong> Cuts on-chain verification cost, not payload
              size — the size ceiling is the binding constraint for SLH-DSA, not compute.
            </li>
            <li>
              <strong>Three schemes, one slot each.</strong> Up to {MAX_SLOTS} slots per account,
              which is enough to hold one key per scheme plus a spare, and keeps the account
              rent-exempt at a predictable size.
            </li>
          </ul>

          <h3>7 · What is new in this build</h3>
          <p>
            Everything in this repository was written for the post-quantum hackathon: the protocol
            encoding, the verifier, the coverage model, the rehearsal UI, and the byte-budget
            analysis. It is not a reskin of an existing product. The only borrowed code is the
            cryptographic primitives and the Solana key derivation — both open source and credited
            below.
          </p>

          <h3>8 · What a production version still needs</h3>
          <ul>
            <li>The native program, deployed on devnet and audited, with the same rule set (and a
              differential test against this verifier).</li>
            <li>Hardware-backed custody of the PQ secret: a Ledger cannot hold a Falcon key yet, so
              passphrase-wrapped software storage plus a social recovery path is the interim.</li>
            <li>Ed25519-PoKoS integration, so unregistered accounts get a migration path too.</li>
            <li>Wallet-native UX: the registration belongs inside Phantom/Solflare, not a separate
              tab. The library here is the piece that would move.</li>
            <li>Scheme policy governed on-chain, so a withdrawal is a single protocol event rather
              than a client-side toggle.</li>
          </ul>

          <h3>9 · References</h3>
          <ul>
            <li>
              <a href="https://solana.com/news/solana-is-going-post-quantum" target="_blank" rel="noreferrer">
                Solana Foundation — Solana Is Going Post-Quantum
              </a>{' '}
              (December 2026): the recovery-key program, Quantumglow, and the scheme table.
            </li>
            <li>
              <a href="https://github.com/anza-xyz/cryptography/tree/master/experimental/ed25519-pokos" target="_blank" rel="noreferrer">
                Anza — Ed25519-PoKoS
              </a>{' '}
              (April 2026): proof of ownership usable after a curve break.
            </li>
            <li>
              <a href="https://github.com/blueshift-gg/solana-falcon512" target="_blank" rel="noreferrer">
                Blueshift — solana-falcon512
              </a>{' '}
              (May 2026): Falcon on-chain, the prior art this builds on.
            </li>
            <li>
              <a href="https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0385-transaction-v1.md" target="_blank" rel="noreferrer">
                SIMD-0385 — Transaction v1
              </a>{' '}
              and{' '}
              <a href="https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0579-keccak-p1600-syscall.md" target="_blank" rel="noreferrer">
                SIMD-0579 — Keccak-p1600
              </a>
              .
            </li>
            <li>
              <a href="https://github.com/paulmillr/noble-post-quantum" target="_blank" rel="noreferrer">
                noble-post-quantum
              </a>{' '}
              — FIPS 204 / 205 / FN-DSA primitives (MIT), and{' '}
              <a href="https://github.com/paulmillr/noble-curves" target="_blank" rel="noreferrer">
                noble-curves
              </a>{' '}
              for Ed25519.
            </li>
          </ul>
        </div>
      </div>
    </>
  );
}
