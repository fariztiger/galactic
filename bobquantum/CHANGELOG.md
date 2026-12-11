# Changelog

## 0.2.0-alpha.1

The alpha that turns a signature wrapper into a toolkit. Backwards compatible at the wire level: scheme codes, account layout and the default domain tag are unchanged, so signatures and accounts produced by 0.1.0-alpha.1 still verify and decode.

### Fixed

- **`amount` coercion in bonded intents.** `normalizeIntent` tested `amount` with a regex only, so `/^[0-9]+$/` coerced the number `1000` to `"1000"` and accepted it. Two callers could construct what they believed was the same intent and produce different bytes. The check is now a `typeof` guard before the regex, and `decodeIntent` re-validates everything it reads.
- `decodeAccount` now rejects scheme code 0 (Ed25519) instead of accepting a slot the program could never have written; the commitment check runs on every slot.
- Instruction decoders reject trailing bytes rather than ignoring them.
- **CLI crashed on a closed pipe.** `bobquantum size | head` raised an unhandled
  `EPIPE`, printed a stack trace and exited 1 — the normal way to read a CLI's
  output looked like a broken tool. Now exits 0, with a regression test.
- `publishConfig.tag` does not do what it looks like it does (npm 10 ignores it),
  so the tag is passed explicitly by the `publish:alpha` script instead.

### Added

- Seven parameter sets (was two), each with a published-spec size table asserted by tests.
- Domain separation per standard: FIPS 204 / FIPS 205 context strings, and length-prefixed framing for Falcon, which has no context parameter.
- Seeded `keygen(seed)` for every scheme, with the seed length enforced — reproducible recovery keys.
- Wire format for `RegisterSlot` / `RecoverAuthority` and the account layout, with encoders, decoders and byte-exact length guarantees.
- Transaction-size budget: legacy 1,232 B, v1 4,096 B, with per-scheme verdicts (`legacy` / `v1-only` / `oversize`).
- An executable rule engine: 8 registration rules, 9 recovery rules, guarded and emergency modes, with a `detail` on every check.
- Readiness scanning: coverage scoring 0–3 by hardness family, fleet reports, deduplicated remediation plans, and a stress test that withdraws each scheme in turn.
- `RecoverySimulator`: an in-memory program enforcing the same rules, for testing wallets before the native program exists.
- CLI: `schemes`, `size`, `keygen`, `drill`, `scan`, `stress`.
- `bobquantum/intent` subpath, so bonded intents can be imported without the
  scheme providers.
- 141 tests, including the numeric-`amount` regression, account commitment tampering, and three attacks that must fail.

### Changed

- `createProvider` returns a frozen provider with an explicit `domain`; the domain is no longer optional at the signature layer.
- `@noble/post-quantum` pinned to `0.8.0`; `@noble/curves` added for Ed25519 verification of the guarded-mode authority signature.

## 0.1.0-alpha.1

First published shape: ML-DSA-44 and Falcon-512 providers behind one interface, canonical intent encoding, seven smoke tests. Two modules of a planned nine; no wire format, no rules, no scanner.
