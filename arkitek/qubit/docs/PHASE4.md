# Phase 4 — putting the post-quantum signature where it cannot be argued with

Phase 4 has three rungs. Only the first is shipped, and it is shipped properly: the other two are a design with
numbers, not code pretending to be finished.

| Rung | What it proves | Status |
| --- | --- | --- |
| **4a — Anchor** | The cluster has a timestamped commitment to the exact attestation bytes | **Shipped, tested** |
| **4b — Registry program** | The chain enforces that a spend was attested, and refuses replays | Designed, runbook below |
| **4c — Verifier program** | The runtime checks the Falcon-512 signature itself | Designed, blocked on compute budget |

---

## 4a — Anchor (shipped)

Each spend transaction carries a second instruction: an SPL Memo of `qubit:v1:<sha256(canonical claim)>`.

```
transaction
├── SystemProgram.transfer    from wallet, to recipient, lamports
└── MemoSq4gq…                "qubit:v1:bb17ad2c…91dc"
```

Why this is not a gimmick:

- The digest is over the **same bytes** the Falcon signature covers, so the anchor and the signature cannot drift apart.
- Anyone can read it back with one RPC call and no trust in this database — the app does exactly that on the
  **verify** action in the activity table, and shows `anchored` only when the memo it reads equals the digest it stores.
- It costs one instruction and a handful of lamports; no program deployment, no upgrade authority, no audit needed.

What it does **not** prove: that the Falcon signature is valid. A memo is data. The cluster records the commitment;
it does not check the maths. That is rung 4b and 4c.

Verification without this app:

```bash
curl -s https://api.devnet.solana.com -X POST -H 'content-type: application/json' -d '{
  "jsonrpc":"2.0","id":1,"method":"getTransaction",
  "params":["<signature>", {"encoding":"jsonParsed","maxSupportedTransactionVersion":0}]
}' | jq -r '.result.meta.logMessages[] | select(test("Memo"))'
```

Compare that string with `sha256` of the claim you think was approved. If they differ, the attestation you are being
shown is not the one that was anchored.

---

## 4b — Registry program (designed)

A small program that turns the anchor into an enforced policy: a spend is only valid if a matching attestation was
recorded first, and each attestation can be consumed once.

```
PDA: ["qubit", wallet_address]

AttestationRecord {
  authority: Pubkey,      // Ed25519 key allowed to record
  scheme: u8,             // 1 = falcon-512, 2 = ml-dsa-44
  pq_key_hash: [u8; 32],  // sha256 of the Falcon public key
  digest: [u8; 32],       // sha256 of the canonical claim
  nonce: u64,             // strictly increasing; replay protection
  consumed: bool,
  bump: u8,
}

record_attestation(digest, nonce)   // authority must sign; nonce == record.nonce + 1
consume(digest)                     // digest must match; flips consumed; rejects reuse
```

The transfer transaction then includes `consume` for its own digest. A wallet whose attestation was never recorded
cannot spend through a guarded account; an attestation cannot be reused for a second spend.

Cost estimate: ~3 accounts, ~120 bytes of account data, both instructions well under 10,000 CU. Deployment is a
single `solana program deploy` with the default upgrade authority.

Runbook (needs a machine with the Solana toolchain — this sandbox has none):

```bash
cargo build-sbf --manifest-path programs/qubit-registry/Cargo.toml
solana program deploy target/deploy/qubit_registry.so --url devnet
# then in QuBit: ANCHOR_MODE=program + PROGRAM_ID=…
```

The app already separates `anchorDigest` (data) from submission (network), so switching memo anchoring for a
`consume` instruction is a change inside `src/lib/chain.ts` and one column, not a rewrite.

---

## 4c — Verifier program (the honest part)

This is the rung everyone skips, and the reason is arithmetic, not effort.

Falcon-512 verification needs:

1. **Hash-to-point** — SHAKE-256 over the message and nonce, rejection-sampled into the ring (variable work).
2. **NTT** — one inverse transform over 512 coefficients: 9 stages × 512 butterflies ≈ 4,600 modular multiplications.
3. **Norm bounds** — squared-norm accumulation and comparisons over the same 512 coefficients.

There is no post-quantum signature precompile on Solana, so all of that runs as SBPF instructions inside the compute
budget: **200,000 CU per instruction by default, 1.4M per transaction**. A 64-bit modular multiply is several
instructions; if each butterfly lands at ~20–40 CU, the NTT alone is 90k–180k CU, before hashing and checks. That is
either "just fits" or "does not", and only a measurement can say which.

Plan, in order, before writing any verifier:

1. **Measure the NTT in isolation.** Port only the transform to a `no_std` SBF program, feed it a fixed vector, and
   read `solana logs` for the consumed CU. This is a one-day experiment that decides the whole rung.
2. **If it fits**, add hash-to-point and the norm checks, then verify against known-good Falcon-512 vectors from the
   reference implementation (never against our own signer — that proves nothing).
3. **If it does not fit**, the honest fallback is already built: 4a anchors the digest and 4b enforces the policy. Say
   "the chain enforces that an attestation exists and was not replayed; the signature itself is verified off-chain",
   and show the compute numbers. That is a stronger story than a program that times out on mainnet.

Constraints that shape the port: `no_std`, no floating point (Falcon decoding uses it in the reference implementation),
fixed 512-coefficient buffers on the stack, and `q = 12289` which fits in 16 bits — so the arithmetic is u64
multiply-and-reduce, not bignum.

---

---

## 4b/4c measured (the number, from a real runtime)

The experiment above ran. `programs/qubit-programs` is a real Solana program, built by CI to
`target/deploy/qubit_programs.so` (41,896 bytes, sBPF v3), loaded into a `solana-test-validator`, and driven over
JSON-RPC by `programs/harness/qubit-check.mjs`. Run
[48855913545](https://github.com/fariztiger/galactic/actions/runs/48855913545), all checks passed:

```text
PASS attestation recorded bytes=128 magic="qubitv1\u0000" nonce=1 digest_matches=true consumed=0
PASS record layout matches the documented 128 bytes
CU_RECORD=6097
PASS repeat nonce rejected (rejected: strictly increasing)
PASS skipped nonce rejected (rejected: strictly increasing)
PASS nonce 2 accepted when it follows 1
PASS mismatched digest rejected (rejected: does not match)
CU_CONSUME=3546
PASS attestation consumed once
PASS replay rejected (rejected: already consumed)
CU_BENCH_TX=510058      # forward NTT + inverse NTT in one instruction
CU_PER_NTT=255029
CU_BUDGET_PER_INSTRUCTION=200000
VERDICT=over budget
```

Three things this settles.

**The registry works and is cheap.** Recording an attestation costs 6,097 CU, consuming one costs 3,546 CU — about
3% and 1.8% of the 200k per-instruction budget. The nonce and replay rules are enforced by the runtime, not by the
client: the rejected cases above are the chain saying no.

**The naive transform does not fit.** 255,029 CU per 512-point NTT is the *upper bound* — this implementation reduces
with `u64 % q`, deliberately the slow, obvious way, because that is what tells you whether there is room. There is not:
one NTT alone is 1.27× the per-instruction ceiling, and Falcon-512 verification needs more than one transform, plus
SHAKE-256 hash-to-point and norm checks.

**So Phase 4c stays what it was.** A Montgomery/Barrett reduction over `u32` limbs buys perhaps 5–10×, which could
bring one transform to roughly 25k–50k CU. Even then a full verification is several transforms plus variable-length
hashing inside one 200k-CU instruction, on a program that would need an audit. The honest architecture is the one
already shipped: **the signature is verified off-chain, and the chain enforces that an attestation exists, belongs to
the wallet, and has not been replayed.** That is what Phases 2 and 4a do, and it is now backed by a measurement rather
than a guess.

The benchmark stays in the program because it is the instrument that would tell us if this verdict changes — with
`--arch v3` and a real validator, re-running it after an arithmetic rewrite costs one CI run.

---

## Deployed on devnet

```
program id   1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk
programdata  GTSzuYvZ4qSTHSJ7DGp5K4cFTVCdbApE4gYeygJyMUKX
explorer     https://explorer.solana.com/address/1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk?cluster=devnet
binary       qubit_programs.so, 45,112-byte ELF, sha256 60b7ea9f…dbf7214 (read from the programdata account)
deployed     slot 532,112,510, 2026-12-12
authority    92qDPj1swiBHUmibKqZABREv5XmZ11aEGXRGJxX1yJ9A — the Playground browser wallet
rent         held by the programdata account, not by the program account
```

That address is publicly checkable: `getAccountInfo` returns `executable: true` for it, the loader owns it, and a
spend the app anchors leaves an invocation of it in the transaction plus a record account behind.

Explorer's own verdict on that page, quoted rather than paraphrased:

- **`Verified Build: Program Source Verified`** — the deployed program matches this repository (slot 532,178,458).
  An earlier revision of this line reported `Program Not Verified`; that record was wrong.
- **`Security.txt: Included`** — the payload is compiled into the program by `solana_security_txt`, so it lives
  inside the deployed bytes; the `program-metadata` account route was never taken, because it needs an
  upgrade-authority signature and its canonical PDA returns `null` on devnet

Neither line is a compliment: deployed is not the same as audited (the audit that exists, GAL-AUD-2026-014,
returns a *qualified* opinion with two high findings), and the security payload is a contact route, not a review.

A copy of the app is deployed at <https://qubit-wallet-fawn.vercel.app> (root directory `arkitek/qubit`), which is

The id is a real, publicly checkable account: `getAccountInfo` returns `executable: true` for it, the loader owns it,
and any transfer the app anchors leaves an invocation of it in the transaction and a record account behind.

A copy of the app is deployed at <https://qubit-wallet-fawn.vercel.app> (root directory `arkitek/qubit`), which is
also the first environment that can actually reach devnet end to end. It runs against an in-memory database, so it
demonstrates the loop rather than keeping a record of it.

**Cross-checked on real devnet.** The first Phantom-signed spend from the deployed app
(`5zaDjrysgxFSPeSDfDmEvKLngmxjDSSkfbnVQML1EZcjmE71LpPKeCXRQ2r4Mp1nLSK3BPqPTDMUqwLHnS2DbvEt`, slot 532,048,508,
finalized) consumed **6097 CU** in the `record_attestation` instruction — identical to `CU_RECORD=6097` measured by
`solana-program-test` in CI. Two validators, one number. The record account it left behind is 128 bytes, owned by the
program.

### How it got there (the part worth recording)

Not with the IDE's Deploy button. Solana Playground compiles with `anchor-cli 1.1.2` (the Solana 3.1 generation),
which emits sBPF **v0**, and devnet has rejected v0 since SIMD-0500 activated — every deploy failed with
`Detected sbpf_version required by the executable which are not enabled`. Its terminal is a restricted REPL with no
`curl`, `wget`, or `python3`, so the built binary cannot be fetched into it either, and the `setting` command exposes
only editor, connection and wallet keys — there is no toolchain version to change.

So the binary came from CI (Agave 4.5, `cargo-build-sbf --arch v3`, `Flags: 0x3`) and was uploaded from the browser
instead: `programs/playground/client/deploy-devnet.ts` fetches it, checks its sha256 against the hash CI published,
writes it into an upgradeable-loader buffer, and calls `DeployWithMaxDataLen`. That is `solana program deploy`,
reimplemented against the loader's wire format — ~46 write transactions, all browser-side.

Two things that cost real lamports while getting there, recorded so nobody repeats them: `DeployWithMaxDataLen` does
not create the program account (it must already exist, 36 bytes, loader-owned, or the loader answers
`invalid account data`), and a script that mints a fresh buffer per attempt strands ~0.29 SOL of rent on every
failure. The shipped script is resumable for exactly that reason.

---

## What is deliberately not here

- No upgrade-authority ceremony, no audit claims. Phase 4c needs both before it should touch mainnet.
- No claim that the on-chain half verifies a Falcon signature. It verifies that an attestation exists and was not
  replayed; the signature check happens off-chain and the UI says so.
