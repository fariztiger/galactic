# Security policy

## Alpha software

BobQuantum is **0.2.0-alpha.1**: unaudited, and not deployed. No on-chain program exists. Do not use it to protect assets you could not afford to lose, and do not treat a green rule report as a security guarantee.

## What the package does and does not do

- It does **not** implement a cryptographic primitive. Signatures come from `@noble/post-quantum`; Ed25519 verification comes from `@noble/curves`. A break in either is a break in this package.
- It does **not** hold keys, sign transactions, or contact an RPC. It produces bytes and verdicts; the caller signs and submits.
- The `RecoverySimulator` is a rule harness, **not** consensus. It has no fees, no rollback, and no adversarial environment.

## Known risks

| Risk | Where it bites |
|---|---|
| Falcon signing uses floating-point FFT; the reference implementation is hard to make constant-time | Side channels in any Falcon signing path, including this package's via noble |
| FN-DSA is not final; the parameter sets may change | Falcon slots registered today may need re-registration |
| Lattice schemes share an assumption | Falcon + ML-DSA is one guess, not two; the scanner says so |
| SLH-DSA signatures exceed the 4,096-byte ceiling | A hash-based slot cannot be used in one transaction yet |
| The rule set is our proposal, not the network's | Solana's native program may differ; see `docs/PROTOCOL.md` §7 |
| Intent freshness depends on a local clock | Clock skew widens or narrows the 900-second window |

## Reporting a vulnerability

Open a private security advisory on the repository (`Security` → `Report a vulnerability`) rather than a public issue. Include the affected version, a minimal reproduction, and the impact you believe it has.

Please do not include live secrets, seed phrases, or funded keys in a report.

We will acknowledge receipt and aim to publish an advisory once a fix is available. There is no bug bounty.
