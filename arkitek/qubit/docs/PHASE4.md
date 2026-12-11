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

## What is deliberately not here

- **No uncompiled Rust in this repository.** A program that has never been built is a liability in a submission; the
  design above is specific enough to build from, and the measurement comes first.
- No upgrade-authority ceremony, no audit claims. Phase 4c needs both before it should touch mainnet.
