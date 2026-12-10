# Submission pack — Lifeline

Copy-paste material for the submission form and for X. Nothing here needs editing except the demo
URL and your handle.

---

## Form fields

**Project name**
Lifeline

**Tagline (max ~80 chars)**
Pre-register quantum-safe recovery keys on Solana — before the curve breaks.

**Track**
Wallets and accounts (recovery keys, post-quantum signatures)

**Links**
- GitHub: https://github.com/fariztiger/galactic
- Live demo: https://lifeline-pq.vercel.app
- X post: _paste the post link here — the entry is invalid without it_
- Builder toolkit (same repo): https://github.com/fariztiger/galactic/tree/arena/b059744b-galactic/bobquantum

**One-liner**
Lifeline is the user-facing half of Solana's recovery-key plan: register a Falcon-512, ML-DSA-44 or
SLH-DSA-128s key against your account now, and prove the account with it after Ed25519 is withdrawn.

---

## Description

A Solana account is controlled by an Ed25519 key, and that public key is public — it sits in account
metadata and in every transaction that ever touched the account. When a quantum computer can recover
private keys from public keys, there is no second factor to fall back on: the account only ever
checked one signature.

Solana's answer, announced in December 2026, is for holders to pre-register post-quantum recovery
keys so the network can move to a key they still control when a scheme is withdrawn. The native
program for that is targeted at Q1 2027. Lifeline is the missing client half, working today.

**What it does**

- **Registers a recovery key** against an existing account without changing its address: the holder
  dual-signs a canonical message with the current Ed25519 authority and the new post-quantum key
  (a proof of possession, so nobody can register a stranger's public key into your account).
- **Implements all three schemes from the plan** — Falcon-512 (FN-DSA), ML-DSA-44 (FIPS 204) and
  SLH-DSA-128s (FIPS 205) — with real key generation, signing and verification in the browser.
- **Models the withdrawal**: flip a scheme to withdrawn in the network's accepted-signature list,
  including Ed25519 itself, and everything that depends on it stops being accepted.
- **Recovers the account** with a surviving slot, rotating the authority to a freshly generated key
  and consuming the slot so a stolen key is not a permanent backdoor.
- **Publishes the rule set** as executable code — 11 rules, each printed with the attack it prevents,
  each covered by an adversarial test.
- **Measures the cost**: real serialized bytes against the 1,232 B legacy and 4,096 B transaction-v1
  ceilings, plus the rent-exempt deposit for the registry account.

**The design decision worth arguing about**

While Ed25519 still works, a recovery requires *both* signatures. Most "add a backup key" designs
skip this, which means a stolen backup key takes an account whose normal key is still perfectly fine.
Lifeline only drops the classical requirement when the network has withdrawn the scheme — shown in
the UI as an explicitly *bypassed* rule rather than a silent one. That transition is the entire point
of the drill.

**The measurement worth arguing about**

Transaction v1's 4,096-byte ceiling is what makes this viable at all, and it is not enough for every
scheme:

| Scheme | Register transaction | Fits? |
|---|---|---|
| Falcon-512 | 1,805 B | v1 ✓ (recovery fits in a legacy 939 B transaction) |
| ML-DSA-44 | 3,974 B | v1 ✓ by 122 bytes |
| SLH-DSA-128s | 8,130 B | ✗ — needs 3 transactions |

So the hash-based option — the one whose security rests on nothing but SHA-256, and therefore the one
you most want as insurance — cannot be registered in one transaction. Lifeline says so rather than
pretending otherwise, and models its registration as pre-committed.

**What was built during the hackathon**

All of it. The protocol encoding, the verifier and its rule set, the coverage model, the drill, the
readiness report, the byte-budget analysis and the 52-test suite were written for this submission.
Dependencies are the cryptographic primitives (`@noble/post-quantum`, `@noble/curves`), BIP-39 and
Solana's standard SLIP-0010 derivation path — all open source and credited in the README.

**Stack**

TypeScript, React 19, Vite. No backend, no RPC, no analytics: the app is a client of two
DOM-free modules (`src/lib/protocol.ts`, `src/lib/registry.ts`) that a wallet could import unchanged.

**Limitations, stated plainly**

Not audited. The registry is a browser-local stand-in for the program account (its 36-byte header and
slot layout are implemented and hex-dumped). Secret keys live in localStorage — fine for a rehearsal,
not for production. Accounts that never registered have no path: that is inherent to the design and
is exactly why this has to exist before the break, not after.

---

## X post drafts

Pick one, post it, and put the link in the submission form. All three are under 280 characters.

**A — the pitch**

```
Solana is going post-quantum. Your account isn't.

Lifeline lets you pre-register Falcon-512 / ML-DSA-44 / SLH-DSA recovery keys today — then prove your account with one after Ed25519 is withdrawn.

Real signatures, real byte budgets, no mock layer.

https://github.com/fariztiger/galactic
```

**B — the design argument**

```
Every "add a backup key" design has the same hole: steal the backup, own the account.

Lifeline requires BOTH signatures while Ed25519 works, and drops the classical one only when the network withdraws it.

Built for Solana's Q1 2027 recovery-key program.
https://github.com/fariztiger/galactic
```

**C — the measurement**

```
Measured PQ signatures against Solana tx v1's 4,096-byte ceiling:

Falcon-512 register: 1,805 B ✓
ML-DSA-44: 3,974 B ✓ (122 B spare)
SLH-DSA-128s: 8,130 B ✗ needs 3 txs

So I built the recovery-key flow around what actually fits.
https://github.com/fariztiger/galactic
```

Suggested tags: `#Solana #PostQuantum #SolanaHackathon`

---

## Demo video script (~75 seconds)

| Time | Show | Say |
|---|---|---|
| 0:00–0:08 | Vault screen, red banner | "This is a Solana account with the same problem as every other: one Ed25519 key, and no second factor when the curve breaks." |
| 0:08–0:22 | Click **Arm Falcon-512**, receipt panel | "One click generates a Falcon-512 key in the tab, signs a canonical message with both keys, and verifies eleven rules — each one printed with the attack it prevents." |
| 0:22–0:32 | Wire & size tab | "The real transaction is 1,805 bytes. Legacy limit is 1,232 — this is why transaction v1 exists." |
| 0:32–0:42 | Arm SLH-DSA, coverage changes | "Two families, not two names. Falcon and ML-DSA are both lattice; hash-based is the independent assumption." |
| 0:42–0:52 | Drill → Withdraw Ed25519 → transfer rejected | "Ed25519 is withdrawn. The signature still computes — it just has no standing." |
| 0:52–1:05 | Run recovery → success, new phrase | "Emergency mode drops the classical requirement, verifies the Falcon signature against the on-chain commitment, rotates the authority, and burns the slot." |
| 1:05–1:15 | Withdraw Falcon too, retry, refusal | "And if the scheme I chose had also fallen — refused. That is why you register two families." |

---

## Judge's checklist

- [ ] `npm test` — 52 tests, including a DOM click-through of the whole drill
- [ ] Open **Readiness** → the byte table and the SLH-DSA caveat
- [ ] Open **Spec** → the rule table with the attack each rule stops, and the threat model
- [ ] Check `src/lib/registry.ts` — every rule is code, not copy
- [ ] Look for a fixture or a hard-coded "verified ✓": there isn't one
