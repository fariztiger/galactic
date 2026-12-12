# Security policy for the QuBit on-chain program

Program id (devnet): `1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk`
Source: `programs/qubit-programs/` in this repository.

This file exists because the program's on-chain `security.txt` metadata points its
`policy` field at it. A policy link that 404s is worse than no link.

## Reporting

Open an issue at <https://github.com/fariztiger/galactic/issues>, or email
`tigerhyip@gmail.com`. Devnet only — no real funds have ever been at risk here.

## What the program does, precisely

Two instructions that write:

- `record_attestation` (tag 0) — stores an attestation digest, a nonce, a scheme
  byte and a Falcon public-key hash in a per-wallet record PDA. 6,097 compute
  units, measured.
- `consume` (tag 1) — marks a stored digest used, once, so a guarded spend cannot
  replay it.

One instruction that measures: `bench_ntt` (tag 2), which runs the Falcon-512
number-theoretic transform twice and returns fingerprints, at 255,029 CU — which
is why Phase 4c is refused rather than attempted: 200,000 CU per instruction is
the ceiling.

## What this program does **not** do

- It does not verify a Falcon signature. No instruction here checks one. The chain
  stores a digest and a public-key hash; the signature is verified off-chain, by
  whoever is asked to trust the spend. `docs/PHASE4.md` says so, and the UI says
  so on the signing page.
- It is not audited.
- It is not a verified build. The deployed bytes were produced in Solana
  Playground and do not match the deterministic rebuild; both hashes are recorded
  in `SUBMISSION.md`.

## Known limits worth stating before anyone relies on this

The record account is owned by the program and is writable only by the program,
but the program has no admin key, no pause, and no upgrade guard beyond the
upgrade authority holding the key.
