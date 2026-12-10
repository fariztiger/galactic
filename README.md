# Lifeline

**Post-quantum recovery keys for Solana accounts.**

Register a Falcon-512, ML-DSA-44 or SLH-DSA-128s key against your account *now*, and prove the
account with it *after* Ed25519 is withdrawn.

> Built for the Solana post-quantum hackathon. Every signature on this page is really produced and
> really verified in your browser. Nothing is mocked.

**Live demo: https://lifeline-pq.vercel.app** · no wallet, no RPC, no install — open it and arm a slot.

---

## The problem, in one paragraph

A Solana account is controlled by an Ed25519 key. Verification needs the public key, so that public
key is written into account metadata and every transaction that ever touched the account. It is not
secret, it cannot be rotated like a password, and there is no second factor — the account only ever
checked one signature. A quantum computer running Shor's algorithm recovers the private key from
that public key, and from then on the attacker signs whatever they like. The Solana Foundation's plan
is to let holders **pre-register quantum-safe recovery keys**, so the network can move to a key the
holder still controls when a scheme is withdrawn. That native program is targeted for **Q1 2027**.

The gap is everything between now and then: there is no way for a holder to register, inspect, or
practise a recovery, and no executable specification of the rules such a program must enforce.
**Lifeline is that missing half.**

## What it does

| | |
|---|---|
| **Register** | Generates a post-quantum keypair in the tab, then dual-signs a canonical message with the current Ed25519 authority *and* the new key (proof of possession). No address change. |
| **Verify** | Re-derives the signed message from the instruction fields and runs 11 rules, reporting each one individually. Registration and recovery both refuse on any required failure. |
| **Withdraw** | Flips a scheme to *withdrawn* in the network's accepted-signature list — including Ed25519 itself — and every operation that depends on it stops being accepted. |
| **Recover** | Rotates the authority to a freshly generated key using a surviving slot, consumes the slot, and shows you the new seed phrase. |
| **Measure** | Real serialized bytes against the 1,232 B legacy and 4,096 B transaction-v1 ceilings, plus the rent-exempt deposit for the registry account. |

## Try it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # 52 tests, including a DOM-level click-through of the whole demo
```

Everything is client-side. No RPC, no server, no keys leaving the tab.

### The 60-second demo

1. **Vault** — the banner says the account has no post-quantum backup. Click **Arm Falcon-512**.
   Watch the receipt: the canonical message, both signatures, the 8 rules each passing with a reason,
   and the real 1,805-byte transaction that needs transaction v1.
2. **Arm SLH-DSA-128s too.** The coverage score moves from *fragile* to *two independent assumptions*
   — lattice and hash. This is the actual recommendation, not a garnish.
3. **Curve-break drill** → **Withdraw Ed25519** → **Submit 1.25 SOL transfer**. Rejected: the
   signature is still mathematically valid, it just has no standing.
4. **Run recovery.** Emergency mode: the classical-signature rule is deliberately bypassed, the
   Falcon signature is verified against the on-chain commitment, the authority rotates to a new key,
   and the slot is consumed.
5. Try the same drill with **Falcon withdrawn as well**. The recovery is refused, because the only
   key that could have saved it was in a family that fell.

## Cryptography

The three schemes are exactly the ones named in the plan. Sizes below are measured by the test suite,
not quoted.

| Scheme | Standard | Family | Public key | Signature | Keygen | Sign | Verify |
|---|---|---|---|---|---|---|---|
| Falcon-512 | FN-DSA | lattice (NTRU) | 897 B | 654–666 B | ~250 ms | ~8 ms | ~0.8 ms |
| ML-DSA-44 | FIPS 204 | lattice (MLWE/MSIS) | 1,312 B | 2,420 B | ~6 ms | ~4 ms | ~2 ms |
| SLH-DSA-128s | FIPS 205 | hash-based (SHA-2) | 32 B | 7,856 B | ~100 ms | ~650 ms | ~0.7 ms |

Primitives come from [`@noble/post-quantum`](https://github.com/paulmillr/noble-post-quantum) (FIPS 204 /
205 / FN-DSA) and [`@noble/curves`](https://github.com/paulmillr/noble-curves) for Ed25519. Nothing is
hand-rolled; the contribution is the protocol, the verifier, and the byte-level accounting.

### Byte budget — the finding worth your attention

The transaction-v1 increase from 1,232 B to 4,096 B is what makes this feasible at all:

| Scheme | Register instruction | Register transaction | Fits? | Recover transaction |
|---|---|---|---|---|
| Falcon-512 | 1,602 B | 1,805 B | transaction v1 | 939 B — legacy |
| ML-DSA-44 | 3,771 B | 3,974 B | transaction v1, 122 B spare | 2,693 B — v1 only |
| SLH-DSA-128s | 7,927 B | 8,130 B | **no — 3 transactions** | 8,129 B — **no** |

ML-DSA registration clears the ceiling by 122 bytes. SLH-DSA-128s cannot be registered in a single
transaction even under v1, so its registration has to be a commit-then-reveal across staged writes
into the same account. Lifeline models the hash-based slot as pre-committed and says so in
**Readiness**, rather than hiding the arithmetic. Note also that Falcon recovery stays inside the
*legacy* size — which matters for any wallet that has not enabled v1 yet.

## The rules the program has to enforce

Each rule exists because a specific attack works without it. The UI prints this table; the verifier
implements it; the tests attack it.

| # | Rule | Attack it stops |
|---|---|---|
| 1 | Domain separation (protocol + instruction + cluster + program id) | Replaying a registration signature as a recovery, or on another cluster |
| 2 | Signed message re-derived from fields | Feeding a valid signature over message A alongside fields describing key B |
| 3 | Current authority signed | Opening a slot against an account you do not control |
| 4 | Scheme accepted by network | Registering into a withdrawn scheme — dead on arrival |
| 5 | Proof of possession of the PQ key | Squatting a slot with a stranger's public key |
| 6 | Freshness and expiry | Submitting a signed intent months later |
| 7 | No duplicate live slot | Evicting a good backup key with one compromised signature |
| 8 | Slot capacity (4) | Unbounded account growth |
| 9 | Slot still active | Reusing a consumed key, i.e. a permanent backdoor |
| 10 | Nonce unseen | Replaying a recovery that any fee payer may submit |
| 11 | Destination valid and distinct | Burning the account by rotating it to itself |

### Two modes, and why the distinction is the whole design

* **Guarded** (Ed25519 still works): recovery requires **both** signatures. Stealing only the PQ key
  cannot take an account whose classical key is still secure. This closes the obvious hole in most
  "add a backup key" designs.
* **Emergency** (Ed25519 withdrawn): the classical requirement is dropped — deliberately, and shown as
  a `bypassed` check — because a signature under a withdrawn scheme is not evidence of anything. The
  PQ signature becomes the sole proof.

The transition between the two is what the drill animates.

## Architecture

```
src/lib/
  bytes.ts      base58, hex, byte helpers (no Buffer, no polyfills)
  schemes.ts    scheme registry: real keygen/sign/verify + metadata
  wallet.ts     BIP-39 -> SLIP-0010 m/44'/501'/0'/0' -> Solana address
  protocol.ts   canonical messages, instruction encoding, account layout, size budgets
  registry.ts   the verifier: 11 rules, coverage model, network policy
  store.tsx     state machine: register, recover, withdraw, event log (localStorage)
src/components/ receipt inspector, slot cards, footprint bar, check list, activity log
src/screens/    Vault · Curve-break drill · Readiness · Spec
tests/          protocol (20) · verifier (27) · UI end-to-end (4)
```

`protocol.ts` and `registry.ts` have no React imports and no DOM dependency: they are the SDK, and the
app is a client of them. A wallet could import the same two files.

## Verification

```
Test Files  3 passed (3)
     Tests  52 passed (52)
```

* **`protocol.test.ts`** — base58 round-trips with leading zeros; key and signature sizes against the
  published figures; bit-flip rejection for all three schemes; canonical message binding and register/
  recover domain separation; wire offsets; compact-u16 boundaries at 128 B; rent arithmetic; account
  layout offsets at bytes 0–3, 4–36 and 36+.
* **`verifier.test.ts`** — one test per rule plus the adversarial case: wrong signer, forged PoP,
  swapped key, withdrawn scheme, duplicate slot, stale intent, future-dated intent, cross-instruction
  replay, capacity, consumed slot, replayed nonce, self-rotation, signature/destination mismatch.
* **`ui.test.tsx`** — renders the real app in jsdom, clicks **Arm Falcon-512**, waits for actual
  Falcon signing to finish, asserts every rule passes, opens the wire tab and the readiness screen,
  then runs the full drill: withdraw Ed25519 → rejected transfer → successful emergency recovery → re-arm the
  consumed scheme under the new authority.

## Alignment with the published plan

| Plan item | Status here |
|---|---|
| Recovery-key native program, Q1 2027 | Client half implemented; rule set executable; wire format and account layout proposed byte-exactly |
| Three schemes (Falcon-512, ML-DSA-44, SLH-DSA-128s) | All three implemented and measured |
| Transaction v1, 4,096 B | Measured: two of three schemes need it, one does not fit even then |
| SIMD-0579 Keccak-p1600 | Noted: reduces verification *cost*, not payload size — size is the binding constraint for SLH-DSA |
| Ed25519-PoKoS | Out of scope, and the reason is stated: it is for accounts that never registered |
| Quantumglow | Out of scope: consensus, not applications |

## What was built during the hackathon

Everything in this repository: the protocol encoding, the verifier and its rule set, the coverage
model, the rehearsal UI, the drill, the byte-budget analysis, and the tests. This is not a reskin of
an existing product. Borrowed dependencies are the cryptographic primitives (`@noble/*`, MIT),
`@scure/bip39`, and `ed25519-hd-key` for Solana's standard derivation path.

## The toolkit: `bobquantum`

The client half of recovery keys is also packaged for other builders, inside this repository at
[`bobquantum/`](./bobquantum): seven post-quantum parameter sets behind one interface, the recovery
wire format, the rule set as executable checks, transaction-size budgets, a readiness scanner, and an
in-memory program for testing wallets before the native one exists. Same code the app runs, with the
app removed.

```bash
cd bobquantum && npm install && npm test
npx bobquantum drill falcon-512
```

It also answers the question the app can only hint at — *what actually fits on chain?* Measured, not
remembered:

| Scheme | register tx | recover tx | verdict |
|---|---|---|---|
| falcon-512 | 1,805 | **939** | recover fits a legacy transaction |
| ml-dsa-44 | 3,974 | 2,693 | both need transaction v1, 122 B spare |
| ml-dsa-65 | 5,503 | 3,582 | registration does **not** fit |
| slh-dsa-sha2-128s | 8,130 | 8,129 | neither fits — hash-based backup needs chunking |

Two lattice schemes are not diversification, and a hash-based slot does not currently fit in a
transaction. Both facts are in the scanner's output rather than its footnotes.

## Honest limitations

* **Not audited.** The primitives are standard; the composition is not. Do not secure real funds with
  keys generated here.
* **The registry is a browser-local stand-in** for the program account. The 36-byte header and slot
  layout are implemented and hex-dumped, so the shape is checkable, but no program is deployed.
* **Secret keys live in localStorage.** Fine for a rehearsal, unacceptable for production — that
  needs OS keystore or hardware custody, and no Ledger holds a Falcon key today.
* **Unregistered accounts have no path.** That is inherent to the design and is why registration must
  happen before the break; Ed25519-PoKoS is the separate primitive for the accounts that miss it.
* **No wallet integration.** Registration belongs inside Phantom/Solflare; `src/lib` is the piece that
  would move into them.

## Credits

* [Solana — *Solana Is Going Post-Quantum*](https://solana.com/news/solana-is-going-post-quantum) (Dec 2026)
* [Anza — Ed25519-PoKoS](https://github.com/anza-xyz/cryptography/tree/master/experimental/ed25519-pokos)
* [Blueshift — solana-falcon512](https://github.com/blueshift-gg/solana-falcon512)
* [SIMD-0385 transaction v1](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0385-transaction-v1.md) · [SIMD-0579 Keccak-p1600](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0579-keccak-p1600-syscall.md)
* noble-post-quantum, noble-curves, scure-bip39 (MIT)

MIT licensed. See [LICENSE](./LICENSE).
