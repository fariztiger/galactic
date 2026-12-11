# BobQuantum

**Post-quantum recovery keys for Solana — the toolkit, not the promise.**

Seven PQ signature parameter sets behind one interface, the wire format for a recovery-key account, the recovery rule set as executable checks, transaction-size budgets against the real 1,232 / 4,096-byte ceilings, a readiness scanner that tells you which of your accounts would survive an Ed25519 withdrawal, and an in-memory program so you can test all of it today.

```bash
# not on npm yet — install from the repository
git clone https://github.com/The-Sovereign-Protocol/projeksesat
cd projeksesat/bobquantum && npm install && npm run build
npx bobquantum drill falcon-512
```

When it is published it will live under the **`alpha`** tag (`npm i bobquantum@alpha`), never on `latest` before 1.0 — a prerelease on `latest` is how a security-adjacent package ends up installed by people who did not choose it. The package is **ESM-only**; there is no CommonJS build.

> **Status: alpha, unaudited, not a security boundary.** Solana's native recovery-key program is targeted for Q1 2027 and does not exist yet. This package implements the *client and rule* half. No cryptography is implemented here — every signature comes from [`@noble/post-quantum`](https://github.com/paulmillr/noble-post-quantum).

---

## Why this exists

Solana's published plan has three dates that matter to anyone holding keys:

| Date | What happens |
|---|---|
| 15 Sep 2026 | Transaction v1 ships: the ceiling moves from 1,232 to 4,096 bytes |
| 31 Mar 2027 | Target for post-quantum asset security |
| Q1 2027 | Native **recovery keys**: accounts pre-register PQ keys so the network can move them to a key the holder still controls when a scheme is withdrawn |

The load-bearing detail is that recovery keys are *pre-registered*. An account that registers nothing today has nothing to recover with later, and there is no retroactive fix — a signature under a withdrawn scheme is not evidence of anything.

So the work that can be done now is the unglamorous part: get the bytes right, decide what the rules are, and tell people honestly what fits in a transaction. That is this package.

## What's in it

| Module | What it gives you |
|---|---|
| `schemes` | Falcon-512/1024, ML-DSA-44/65/87, SLH-DSA-SHA2-128s/128f — keygen (optionally seeded), sign, verify, with domain separation done per standard |
| `messages` | The canonical text a user approves, and a signature over it |
| `solana` | Instruction encoders, account layout, key commitments, transaction-size budgets |
| `verifier` | 8 registration rules and 9 recovery rules as executable checks, in two modes |
| `readiness` | Per-account risk, coverage scoring, fleet scans, stress tests, rotation plans |
| `simulator` | An in-memory program that enforces the same rules, so wallets can be tested before 2027 |

## Sixty seconds

```js
import { ed25519 } from '@noble/curves/ed25519.js';
import {
  base58Encode, createProvider, encodeRegisterInstruction,
  footprintFor, describeFootprint, registerSlotMessage,
  transactionSize, verifyRegistration,
} from 'bobquantum';

const provider = createProvider('falcon-512');
const keys = provider.keygen();

const authoritySecret = ed25519.utils.randomSecretKey();
const authority = base58Encode(ed25519.getPublicKey(authoritySecret));

const now = Math.floor(Date.now() / 1000);
const message = registerSlotMessage({
  cluster: 'devnet',
  authority,
  scheme: 'falcon-512',
  publicKey: keys.publicKey,
  nonce: '00112233445566778899aabbccddeeff',
  issuedAt: now,
  expiresAt: now + 900,
});

const data = encodeRegisterInstruction({
  scheme: 'falcon-512',
  publicKey: keys.publicKey,
  signature: provider.sign(new TextEncoder().encode(message), keys.secretKey),
  nonce: '00112233445566778899aabbccddeeff',
  issuedAt: now,
  expiresAt: now + 900,
});

console.log(message);                       // exactly what the user approves
console.log(data.length, 'bytes of ix data');
console.log(transactionSize(data.length));  // 1,795 — needs transaction v1
console.log(describeFootprint(footprintFor('falcon-512', 'register')));
```

## The size table

Measured with `@noble/post-quantum@0.8.0` on Node 22, and asserted by the test suite. Sizes are maxima — Falcon signatures are variable-length.

| Scheme | Standard | pk | max sig | register tx | recover tx | verdict |
|---|---|---|---|---|---|---|
| falcon-512 | FN-DSA (not final) | 897 | 666 | 1,805 | **939** | recover fits **legacy** |
| falcon-1024 | FN-DSA (not final) | 1,793 | 1,280 | 3,315 | 1,553 | both need v1 |
| ml-dsa-44 | FIPS 204 cat 2 | 1,312 | 2,420 | 3,974 | 2,693 | both need v1, 122 B spare |
| ml-dsa-65 | FIPS 204 cat 3 | 1,952 | 3,309 | 5,503 | 3,582 | **register does not fit** |
| ml-dsa-87 | FIPS 204 cat 5 | 2,592 | 4,627 | 7,461 | 4,900 | **neither fits** |
| slh-dsa-sha2-128s | FIPS 205 | 32 | 7,856 | 8,130 | 8,129 | **neither fits** |
| slh-dsa-sha2-128f | FIPS 205 | 32 | 17,088 | 17,363 | 17,362 | **neither fits** |

Three consequences, and they are the reason the toolkit exists:

1. **Falcon-512 is the only scheme that recovers an account in a legacy transaction.** If you want recovery to work without fee-payer gymnastics, that is the one.
2. **ML-DSA-65 and ML-DSA-87 cannot register at all** in one transaction today. They are usable as recovery keys only if the write is split, which changes the account model, not just the wallet UX.
3. **No SLH-DSA signature fits a transaction.** 7,856 bytes against a 4,096-byte ceiling means hash-based backup requires chunked verification across transactions. The readiness scanner says this out loud instead of recommending a slot that cannot be used.

Timings on the same machine, for planning: Falcon-512 keygen 236 ms / sign 13 ms; ML-DSA-44 keygen 3 ms / sign 11 ms; SLH-DSA-128s keygen 101 ms / sign 610 ms. Client-side signing of a recovery is fine; anything per-transaction at fleet scale is not.

## Domain separation: done per standard, and documented

A signature that is valid over "a message" is not a signature over "a recovery for this account on this cluster". Every signature here is bound to a domain tag, but the three standards disagree about how:

| Scheme | Mechanism | Note |
|---|---|---|
| ML-DSA | FIPS 204 context string | standard, ≤ 255 bytes |
| SLH-DSA | FIPS 205 context string | standard, ≤ 255 bytes |
| Falcon | **`u32le(len(domain)) ‖ domain ‖ message`** | BobQuantum convention: FN-DSA has no context parameter |

The Falcon framing is *ours*, not the standard's. A verifier built with another library must reproduce it byte for byte, or signatures will not interoperate. That is written into `docs/PROTOCOL.md` and asserted by a test.

The default domain, `BobQuantum:client-signature:v1`, is kept identical to the 0.1.0 alpha so signatures made then still verify.

## The recovery rules

Registration is authorised by the current Ed25519 authority, because registration happens *before* any break. Recovery has two modes, and the difference is the point.

**Guarded mode** — Ed25519 still works. Recovery needs **both** signatures: the classical authority and the registered PQ key. Holding only the PQ secret cannot move the account.

**Emergency mode** — Ed25519 has been withdrawn. Only the PQ signature counts, because a signature under a broken scheme proves nothing. The rule is reported as `bypassed`, never silently dropped.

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
// requireValid(report) throws RuleError with the failed labels
```

Every check carries a `detail` explaining *why the rule exists*, so the report doubles as the argument for the rule.

## Readiness: which accounts would actually survive

```js
import { scanFleet, stressTest, withdraw, DEFAULT_NETWORK } from 'bobquantum';

const report = scanFleet(accounts);        // accounts decoded with decodeAccount()
console.log(report.headline);              // 5/6 accounts survive an Ed25519 withdrawal (83%), 1 unprotected
console.log(report.topActions);            // deduplicated, prioritised

stressTest(accounts).forEach((result) => {
  console.log(result.scheme, '→ stranded:', result.stranded);
});
```

Coverage scores 0–3:

- **0** no live slot — unprotected
- **1** one family — a single point of failure
- **2** two families (lattice + hash-based) — two independent assumptions
- **3** three slots across both families

Two lattice schemes are **not** diversification: Falcon and ML-DSA fall to the same advance. The scanner says so, and `independentSchemes('falcon-512')` returns only SLH-DSA.

The stress test withdraws each scheme in turn — including Ed25519 itself — and names the accounts that stop being recoverable. That is the report to hand to whoever signs off on a treasury wallet.

## The simulator

```js
import { RecoverySimulator } from 'bobquantum';

const program = new RecoverySimulator({ cluster: 'devnet' });
const pq = program.keypair('falcon-512');

program.register({ /* …both signatures… */ });
program.recover({ /* …slot 0 → new authority… */ });

program.fleet();   // → input for scanFleet()
```

It keeps the same account layout, returns the same instruction bytes, and enforces the same rules in the same order. A wallet integration written against it should port to the real program without changes above the submission call. It is a rule harness, not a chain: no fees, no confirmations, no rollback.

## CLI

```bash
bobquantum schemes                 # catalogue, standards, domain mechanism
bobquantum size [scheme]           # footprint against both ceilings
bobquantum keygen <scheme>         # key pair
bobquantum drill [scheme]          # register + recover + replay + two attacks that must fail
bobquantum scan                    # demo fleet readiness
bobquantum stress                  # withdraw each scheme in turn

--ed25519-broken | --ed25519-deprecated | --lifeline
```

`bobquantum drill` is the one to run first: it prints every rule that ran, the transaction size at each step, and then three things that must fail — a replay, a redirect to another destination, and a stale intent.

## API

```js
// schemes
createProvider(id, domain?)        // → { keygen(seed?), sign, verify, spec, domain }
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

Subpath imports work too: `bobquantum/schemes`, `/solana`, `/messages`, `/verifier`, `/readiness`.

## Where this lives

The canonical home is [`The-Sovereign-Protocol/projeksesat`](https://github.com/The-Sovereign-Protocol/projeksesat/tree/main/bobquantum), under `bobquantum/`. It is also mirrored inside `fariztiger/galactic` from the hackathon build, but issues, pull requests and releases belong in the Sovereign Protocol repository.

## Compatibility

Scheme codes and account layout are shared with the Lifeline reference app (scheme codes 0–3 are the three schemes named in Solana's plan). Pass `protocolTag: 'lifeline/v1'` to build messages Lifeline signs. Existing alpha.1 signatures verify unchanged.

## What this is not

- **Not the native program.** No on-chain code, no deployed program id — `PROGRAM_ID` is a deterministic placeholder.
- **Not audited.** The rule set is an argument, not a guarantee.
- **Not a chain client.** No RPC, no transaction building, no keys on disk. You bring the signing and the submission.
- **Not a cryptography implementation.** Falcon's floating-point signing risk is inherited from the reference implementation, not introduced here.
- **Not published to npm.** Install from git, or build locally.

## Development

```bash
npm install
npm test          # build + 141 tests
npm run examples  # three runnable scripts
npm run pack:check
npm run publish:dry   # what would ship, on which dist-tag
```

Releasing is written down step by step in [docs/PUBLISHING.md](./docs/PUBLISHING.md), including how to avoid the two mistakes that matter: a prerelease landing on `latest`, and a token on a laptop. CI can publish with a provenance attestation via `.github/workflows/bobquantum-publish.yml`.

Tests cover byte-exact wire vectors, size budgets, domain separation across all seven schemes, seeded keygen determinism, every registration and recovery rule failing on purpose, account commitment tampering, the numeric-`amount` regression, the simulator, the scanner, and the CLI.

## License

MIT.
