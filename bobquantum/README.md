<p align="center">
  <img src="./docs/img/banner.png" alt="BobQuantum — Bob assembling a post-quantum lattice over Solana" width="100%">
</p>

<p align="center">
  <sub><strong>Bob</strong> builds the lattice; the lattice is the part that survives the quantum computer.</sub>
</p>

<p align="center">
  <a href="https://github.com/The-Sovereign-Protocol/bobquantum/actions"><img alt="tests" src="https://img.shields.io/badge/tests-141%20passing-10B981?style=flat-square&labelColor=0E1116"></a>
  <img alt="license" src="https://img.shields.io/badge/license-MIT-EAB308?style=flat-square&labelColor=0E1116">
  <img alt="standards" src="https://img.shields.io/badge/standards-FIPS%20204%20%C2%B7%20FIPS%20205-EAB308?style=flat-square&labelColor=0E1116">
  <img alt="falcon" src="https://img.shields.io/badge/Falcon--512-FN--DSA%20not%20final-F59E0B?style=flat-square&labelColor=0E1116">
  <img alt="node" src="https://img.shields.io/badge/node-%E2%89%A520.19-0E1116?style=flat-square&labelColor=0E1116">
  <img alt="module" src="https://img.shields.io/badge/module-ESM%20only-0E1116?style=flat-square&labelColor=0E1116">
  <img alt="status" src="https://img.shields.io/badge/status-alpha-EAB308?style=flat-square&labelColor=0E1116">
  <!-- after the first publish, add:
  <a href="https://www.npmjs.com/package/bobquantum"><img alt="npm" src="https://img.shields.io/npm/v/bobquantum?style=flat-square&labelColor=0E1116&color=EAB308"></a>
  -->
</p>

<h3 align="center">Post-quantum recovery keys for Solana — the wire format, the rules, and the receipts.</h3>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#the-size-table">Size table</a> ·
  <a href="#the-recovery-rules">Rules</a> ·
  <a href="#readiness">Readiness</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#api">API</a> ·
  <a href="./docs/PROTOCOL.md">Protocol</a> ·
  <a href="./docs/PUBLISHING.md">Publishing</a>
</p>

> **Alpha, unaudited, and not a security boundary.** Solana's native recovery-key program is targeted for Q1 2027 and does not exist yet; this package implements the client and rule half. No cryptography is implemented here — every signature comes from [`@noble/post-quantum`](https://github.com/paulmillr/noble-post-quantum). Do not protect assets you could not afford to lose.

---

## Why this exists

Solana's published plan has three dates that matter to anyone holding keys:

| Date | What happens | Why it matters here |
|---|---|---|
| 15 Sep 2026 | Transaction v1 ships, ceiling **1,232 → 4,096 bytes** | Decides which PQ schemes fit in a transaction at all |
| 31 Mar 2027 | Target for post-quantum **asset security** | The deadline for every account you are responsible for |
| Q1 2027 | Native **recovery keys**: accounts pre-register PQ keys | Unregistered accounts have no path, and no retroactive fix |

The load-bearing detail is *pre-registration*. An account that registers nothing today has nothing to recover with later. And a signature under a withdrawn scheme is not evidence of anything — which is why the recovery rule set, not the signature algorithm, is the hard part.

So the work that can be done now is unglamorous: get the bytes right, decide what the rules are, and say honestly what fits in a transaction. That is this package.

---

## Quick start

```bash
git clone https://github.com/The-Sovereign-Protocol/bobquantum
cd bobquantum && npm install && npm run build
npx bobquantum drill falcon-512     # register, recover, then watch three attacks fail
```

The whole thesis in one command — every rule that ran, the transaction size at each step, then a replay, a redirect and a stale intent, all rejected:

```console
── Drill · register falcon-512 on devnet ─────────────────────────────
authority    2wixmvPTudipZV56JHo2zPVpej7EhUYoc9LgZU32cYUK
pq scheme    falcon-512 (FN-DSA (NIST additional signature scheme; not yet final))
program id   DuGc4wLZUHdbtrXt7wPHPsfDxrVhWdQsXLmHqvxeXwgy
protocol tag bobquantum/v1
  [ ok ] Domain separation
  [ ok ] Signed message matches the fields
  [ ok ] Current authority signed
  [ ok ] Proof of possession of the PQ key
  [ ok ] Scheme accepted by the network
  [ ok ] Intent is fresh
  [ ok ] No live slot for this scheme
  [ ok ] Slot capacity
  mode: guarded · all required rules passed
  account    1 slot · 1590 B ix data
  tx size    1793 B — requires transaction v1, 2291 B to spare
  decoded    falcon-512 · pk 897 B · sig 654 B

── Replay the same recovery ──────────────────────────────────────────
  rejected: no recovery account at 4Hjxj…hithqZ
  the account moved, the slot is spent and the nonce is used: the same bytes buy nothing

── What the rules catch ──────────────────────────────────────────────
redirect: a signature over one destination re-pointed at another
  rejected by PQ recovery signature + Classical signature requirement
staleness: a recovery signed five thousand seconds ago
  rejected by Intent is fresh
```

Falcon signatures are variable-length, which is why the drill shows `654 B` while the budget table below quotes the `666 B` maximum.

### Use it as a library

```js
import { ed25519 } from "@noble/curves/ed25519.js";
import {
  base58Encode, createProvider, describeFootprint, encodeRegisterInstruction,
  footprintFor, registerSlotMessage, transactionSize, verifyRegistration,
} from "bobquantum";

const provider = createProvider("falcon-512");
const keys = provider.keygen();                 // or keygen(seed) for a reproducible key

const authoritySecret = ed25519.utils.randomSecretKey();
const authority = base58Encode(ed25519.getPublicKey(authoritySecret));

const now = Math.floor(Date.now() / 1000);
const message = registerSlotMessage({
  cluster: "devnet",
  authority,
  scheme: "falcon-512",
  publicKey: keys.publicKey,
  nonce: "00112233445566778899aabbccddeeff",
  issuedAt: now,
  expiresAt: now + 900,
});

const data = encodeRegisterInstruction({
  scheme: "falcon-512",
  publicKey: keys.publicKey,
  signature: provider.sign(new TextEncoder().encode(message), keys.secretKey),
  nonce: "00112233445566778899aabbccddeeff",
  issuedAt: now,
  expiresAt: now + 900,
});

console.log(message);                              // exactly what the user approves
console.log(transactionSize(data.length));         // 1,795 → needs transaction v1
console.log(describeFootprint(footprintFor("falcon-512", "register")));
```

---

## The size table

Measured with `@noble/post-quantum@0.8.0` on Node 22 and asserted by the test suite. Sizes are maxima.

| Scheme | Standard | pk | max sig | register tx | recover tx | verdict |
|---|---|---|---|---|---|---|
| falcon-512 | FN-DSA (not final) | 897 | 666 | 1,805 | **939** | recover fits **legacy** |
| falcon-1024 | FN-DSA (not final) | 1,793 | 1,280 | 3,315 | 1,553 | both need v1 |
| ml-dsa-44 | FIPS 204 cat 2 | 1,312 | 2,420 | 3,974 | 2,693 | both need v1, 122 B spare |
| ml-dsa-65 | FIPS 204 cat 3 | 1,952 | 3,309 | 5,503 | 3,582 | **register does not fit** |
| ml-dsa-87 | FIPS 204 cat 5 | 2,592 | 4,627 | 7,461 | 4,900 | **neither fits** |
| slh-dsa-sha2-128s | FIPS 205 | 32 | 7,856 | 8,130 | 8,129 | **neither fits** |
| slh-dsa-sha2-128f | FIPS 205 | 32 | 17,088 | 17,363 | 17,362 | **neither fits** |

Three consequences, and they are the reason this package exists:

1. **Falcon-512 is the only scheme that recovers an account inside a legacy transaction.** If recovery must work without relying on a fee payer, that is the one.
2. **ML-DSA-65 and ML-DSA-87 cannot register at all** in one transaction today. Usable as recovery keys only with a split write, which changes the account model, not just the wallet UX.
3. **No SLH-DSA signature fits a transaction.** 7,856 bytes against a 4,096-byte ceiling means hash-based backup needs chunked verification across transactions — so the scanner reports such a slot as covering the account *in principle, not yet in one transaction*.

Timings for planning, same machine: Falcon-512 keygen 236 ms / sign 13 ms; ML-DSA-44 keygen 3 ms / sign 11 ms; SLH-DSA-128s keygen 101 ms / sign 610 ms. Client-side recovery is fine; anything per-transaction at fleet scale is not.

---

## Domain separation

A signature over "a message" is not a signature over "a recovery for this account on this cluster". Every signature is bound to a domain tag, but the standards disagree about how:

| Scheme | Mechanism | Note |
|---|---|---|
| ML-DSA | FIPS 204 `context` | standard, ≤ 255 bytes |
| SLH-DSA | FIPS 205 `context` | standard, ≤ 255 bytes |
| Falcon | `u32le(len(domain)) ‖ domain ‖ message` | **BobQuantum convention** — FN-DSA has no context parameter |

The Falcon framing is ours, not the standard's. Another implementation must reproduce it byte for byte or signatures will not interoperate (`docs/PROTOCOL.md` §2, asserted by a test). The default domain, `BobQuantum:client-signature:v1`, is byte-identical to the 0.1 alpha so older signatures still verify.

---

## The recovery rules

Registration is authorised by the current Ed25519 authority, because registration happens *before* any break. Recovery has two modes, and the difference is the whole design.

**Guarded** — Ed25519 still works: recovery needs **both** the classical authority and the registered PQ key. Holding only the PQ secret cannot move the account.

**Emergency** — Ed25519 has been withdrawn: only the PQ signature counts, because a signature under a broken scheme proves nothing. The rule is reported as `bypassed`, never silently dropped.

| Registration | Recovery |
|---|---|
| Domain separation | Domain separation |
| Message matches the fields | Message matches the fields |
| Current authority signed | Slot exists and is active |
| Proof of possession of the PQ key | Scheme still accepted |
| Scheme accepted by the network | PQ signature |
| Intent is fresh | Nonce unused |
| No live slot for this scheme | Intent is fresh |
| Slot capacity (4) | Destination valid and distinct |
| | Classical guard (guarded mode only) |

```js
const report = verifyRecovery({ /* … */ });
for (const check of report.checks) console.log(check.ok, check.label, check.detail);
requireValid(report);   // throws RuleError listing the failed labels
```

Every check carries a `detail` explaining *why the rule exists*, so the report doubles as the argument for the rule.

---

## Readiness

Feed it account state (decoded with `decodeAccount`, or mocked) and it tells you which accounts would actually survive:

```js
import { scanFleet, stressTest, withdraw, DEFAULT_NETWORK } from "bobquantum";

const report = scanFleet(accounts);
console.log(report.headline);      // 5/6 accounts survive an Ed25519 withdrawal (83%), 1 unprotected
console.log(report.topActions);    // deduplicated, prioritised

stressTest(accounts).forEach((result) => {
  console.log(result.scheme, "→ stranded:", result.stranded);
});

const emergency = scanFleet(accounts, withdraw(DEFAULT_NETWORK, "ed25519"));
```

Coverage scores 0–3: **0** unprotected · **1** one hardness family · **2** two families (lattice + hash-based) · **3** three slots across both families.

Two lattice schemes are **not** diversification: Falcon and ML-DSA fall to the same advance, and `independentSchemes("falcon-512")` returns only SLH-DSA. The scanner says that out loud rather than counting slots.

---

## Simulator

```js
import { RecoverySimulator } from "bobquantum";

const program = new RecoverySimulator({ cluster: "devnet" });
const pq = program.keypair("falcon-512");

program.register({ /* both signatures */ });
program.recover({ /* slot 0 → new authority */ });
program.fleet();   // → input for scanFleet()
```

Same account layout, same instruction bytes, same rules in the same order. A wallet integration written against it should port to the real program without changes above the submission call. It is a rule harness, not a chain: no fees, no confirmations, no rollback.

---

## CLI

```bash
bobquantum schemes                 # catalogue, standards, domain mechanism
bobquantum size [scheme]           # footprint against both ceilings
bobquantum keygen <scheme>         # key pair
bobquantum drill [scheme]          # register, recover, replay, redirect, stale intent
bobquantum scan                    # demo fleet readiness
bobquantum stress                  # withdraw each scheme in turn

--ed25519-broken | --ed25519-deprecated | --lifeline
```

---

## API

```js
// schemes
createProvider(id, domain?)        // { keygen(seed?), sign, verify, spec, domain }
independentSchemes(id)             // schemes not sharing a hardness assumption
getScheme(id) / listSchemes() / SCHEME_IDS

// messages
registerSlotMessage(fields) / recoverAuthorityMessage(fields)
messageKind(message) / messageField(message, key)

// solana
encodeRegisterInstruction / decodeRegisterInstruction
encodeRecoverInstruction  / decodeRecoverInstruction
encodeAccount / decodeAccount / accountSize / rentExemptLamports
transactionSize / transactionFootprint / footprintFor / describeFootprint
pqKeyHash / PROGRAM_ID

// verifier
verifyRegistration(input) / verifyRecovery(input) / requireValid(report)
coverageFor(slots, network) / DEFAULT_NETWORK / RuleError

// readiness
scanWallet / scanFleet / rotationPlan / stressTest / withdraw / recommendScheme / explain

// simulator
new RecoverySimulator(options) → register / recover / keypair / account / accountBytes / fleet
```

Subpaths work too: `bobquantum/schemes`, `/solana`, `/messages`, `/verifier`, `/readiness`, `/intent`.

---

## Project layout

```
├── src/
│   ├── core/bytes.ts        its own base58/hex — no Buffer, no node: imports
│   ├── schemes/             seven providers + specs, one interface
│   ├── solana/              wire format, account layout, size budgets
│   ├── verifier/            the rule engine, both modes
│   ├── readiness.ts         scoring, fleet scans, stress tests
│   ├── simulator.ts         in-memory program
│   ├── messages.ts          canonical text a user signs
│   ├── intent.ts            bonded authorization intents
│   └── cli.ts               the commands above
├── test/                    141 tests, node:test
├── examples/                arm-a-slot · dual-signature · readiness-scan
└── docs/
    ├── PROTOCOL.md          normative: bytes, codes, rules
    ├── PUBLISHING.md        the release runbook
    └── img/                 banner + social preview
```

---

## Development

```bash
npm install
npm test          # build + 141 tests
npm run examples  # three runnable scripts
npm run pack:check
npm run publish:dry   # what would ship, on which dist-tag
```

Tests cover byte-exact wire vectors, size budgets, domain separation across all seven schemes, seeded keygen determinism, every registration and recovery rule failing on purpose, account commitment tampering, the numeric-`amount` regression, the simulator, the scanner, and the CLI (including the `| head` pipe case).

Releasing is written down step by step in [`docs/PUBLISHING.md`](./docs/PUBLISHING.md), including the two mistakes that matter: a prerelease landing on `latest`, and a token on a laptop.

---

## Compatibility

Scheme codes and account layout are shared with the Lifeline reference app: codes `0–3` are the three schemes named in Solana's plan, so accounts written there decode here unchanged. Pass `protocolTag: "lifeline/v1"` to build messages Lifeline signs.

The package is **ESM-only** and Node **≥ 20.19**; there is no CommonJS build.

---

## What this is not

- **Not the native program.** No on-chain code, no deployed program id — `PROGRAM_ID` is a deterministic placeholder.
- **Not audited.** The rule set is an argument, not a guarantee.
- **Not a chain client.** No RPC, no transaction building, no keys on disk. You bring the signing and the submission.
- **Not a cryptography implementation.** Falcon's floating-point signing risk is inherited from the reference implementation, not introduced here.

---

## License

MIT © BobQuantum contributors. See [LICENSE](./LICENSE) and [SECURITY.md](./SECURITY.md).
