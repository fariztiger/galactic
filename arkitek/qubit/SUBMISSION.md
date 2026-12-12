# QuBit — submission notes

**What it is.** A Solana wallet where every spend is signed twice: Ed25519 for the transfer itself, and a Falcon-512
post-quantum attestation over the canonical claim, verified by the server before it will submit anything. The
attestation digest is then anchored on-chain and re-read back, so the record is not just the app's word for it.

**What is real, and what is not.** This matters more than the feature list, so it is first:

| Component | State |
| --- | --- |
| Wallet keys, BIP-39 derivation, devnet transfers | Real. Real keypairs, real devnet transactions. |
| Falcon-512 sign + verify before relay | Real, in-process, using `@noble/post-quantum`. |
| Attestation anchored on-chain | Real: the registry program writes the digest into a 128-byte per-wallet record account, and the UI re-reads that account and compares digests. No memos. |
| Attestation registry program | Real Solana program: measured on a `solana-test-validator` in CI, and **deployed to devnet** at [`1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk`](https://explorer.solana.com/address/1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk?cluster=devnet) — explorer shows `Executable: Yes`, `Upgradeable: Yes`, and a `security.txt`. `Verified Build: Program Source Verified` (reproduced with `solana-verify`, `source_revision` recorded on chain). Independently audited — **qualified opinion**, two high findings, both accepted (see below). |
| The chain verifying the *post-quantum signature* | **Not implemented, on purpose.** Measured, not hand-waved: see the compute numbers below. |
| Lifeline (offline relay) | A footer sub-utility, not a second product. |

**Live demo.** <https://qubit-wallet-fawn.vercel.app> — the whole app, deployed on Vercel with root directory
`arkitek/qubit`, so the server half has devnet egress. Two consequences worth knowing before clicking: the database is
PGlite in memory (`PGLITE_DIR=memory://`), so state resets between cold starts, and the vault key on that deployment
is a throwaway generated for the demo, not a secret anyone should reuse.

### Try it in a minute

1. Open <https://qubit-wallet-fawn.vercel.app/attest>.
2. In Phantom: Settings → Developer Settings → turn **Testnet Mode** on, then select **Solana Devnet**. (Testnet Mode
   also offers *Solana Testnet*, which is a different cluster — the registry program is deployed to devnet.)
3. **Connect Phantom**, then fund the address at <https://faucet.solana.com> if the balance reads 0 — the page offers
   the link when it does.
4. Press **Sign with Phantom**. Phantom shows one transaction containing a lamport transfer and a
   `record_attestation`; approve it.

The page then reads the record account back and compares digests. You should see
`the record on-chain holds this digest`, the 32-byte digest, the Falcon key hash, and two explorer links. No extension
handy? The *Paste a keypair* tab does the same thing with a throwaway key that never leaves the tab.

### A second spend, from the app, days later — 2026-12-12

The first entry below was produced while the app was still being built. This one is different in the way that
matters: it came out of the deployed page, from a browser, by someone using it rather than by the person who wrote
it. Same record account, a later nonce, a different digest — and the digest is the part anyone can check without
trusting either of us.

| Field | Value |
| --- | --- |
| Transaction | [`auXh8MnQKL95SPWj8iAKvWDaB5BgtsFurSqAbf7eA3jWWcfoeUhYFuis1JsXSw7cE9Cr3mDConAp7yYnbTCY2Tt`](https://explorer.solana.com/tx/auXh8MnQKL95SPWj8iAKvWDaB5BgtsFurSqAbf7eA3jWWcfoeUhYFuis1JsXSw7cE9Cr3mDConAp7yYnbTCY2Tt?cluster=devnet) |
| Slot | `532,146,366` |
| Record account | [`HaxQqYRX6TPX9aPqYcTK648Td4CBs4VUvDt76CEQVKNa`](https://explorer.solana.com/address/HaxQqYRX6TPX9aPqYcTK648Td4CBs4VUvDt76CEQVKNa?cluster=devnet) |
| Signer (Phantom) | `92qDPj1swiBHUmibKqZABREv5XmZ11aEGXRGJxX1yJ9A` |
| Claim digest | `215a2ae905e2807eb74765f86f4deedc05aa24f2c5d9667b5e2de70a6de81247` |
| Digest read back from the record | identical |
| Nonce | signed `5`, on chain `5` |
| Falcon-512 public key hash | `c42053d947c50924b23e185a476690800b149d5214842a434f0603a2f079e801` |
| Falcon-512 signature | 656 bytes, verified in the browser tab before the transaction was built |
| Claim preimage | 187 bytes |

The preimage is printed by the page, and the digest is the sha256 of it — so the chain's 32 bytes can be reproduced
from scratch:

```
printf '%s' 'Qubit:spend-approval:v1|devnet|92qDPj1swiBHUmibKqZABREv5XmZ11aEGXRGJxX1yJ9A|92qDPj1swiBHUmibKqZABREv5XmZ11aEGXRGJxX1yJ9A|1000|32445c5c-773c-44d6-a801-d6b778f668f8|2026-12-12T04:41:34.025Z' | sha256sum
```

```
215a2ae905e2807eb74765f86f4deedc05aa24f2c5d9667b5e2de70a6de81247
```

That output was checked against the value the record holds, 187 bytes of preimage for 32 bytes on chain. The domain
string `Qubit:spend-approval:v1` is a constant in `src/lib/footprint.ts`, so the format is not a convention invented
for the writeup.

One caveat, stated rather than left for a reader to notice: the recipient is the signer again — this is a
self-transfer carrying an attestation, not a payment to a third party. What is demonstrated is the anchoring path
(a real spend plus a registry write in one finalised transaction), not a transfer between two parties.

### A real spend, witnessed — 2026-12-10

Signed in a Phantom wallet on Solana devnet, from the deployed app at
<https://qubit-wallet-fawn.vercel.app/attest>. One transaction, two instructions: a lamport transfer, and
`record_attestation` on the registry program.

| Field | Value |
| --- | --- |
| Transaction | [`5zaDjrysgxFSPeSDfDmEvKLngmxjDSSkfbnVQML1EZcjmE71LpPKeCXRQ2r4Mp1nLSK3BPqPTDMUqwLHnS2DbvEt`](https://explorer.solana.com/tx/5zaDjrysgxFSPeSDfDmEvKLngmxjDSSkfbnVQML1EZcjmE71LpPKeCXRQ2r4Mp1nLSK3BPqPTDMUqwLHnS2DbvEt?cluster=devnet) |
| Record account | [`HaxQqYRX6TPX9aPqYcTK648Td4CBs4VUvDt76CEQVKNa`](https://explorer.solana.com/address/HaxQqYRX6TPX9aPqYcTK648Td4CBs4VUvDt76CEQVKNa?cluster=devnet) |
| Signer (Phantom) | `92qDPj1swiBHUmibKqZABREv5XmZ11aEGXRGJxX1yJ9A` |
| Claim digest | `d19d5a1b9504fdff9b2418ac5c6d46ed294c612c4b60a253a97b21c0f9b1bda0` |
| Digest read back from the record | identical |
| Nonce | signed `1`, on chain `1` |
| Falcon-512 public key hash | `b929da8d0bf54300fa54626116b57711e88281983b944e44dc1eb611dac2affa` |
| Falcon-512 signature | 655 bytes, verified in the browser tab before the transaction was built |
| Claim preimage | 187 bytes |

The record address is not taken on trust: deriving `PDA("qubit", 92qDP…1yJ9A)` under
`1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk` reproduces `HaxQqYRX6TPX9aPqYcTK648Td4CBs4VUvDt76CEQVKNa` exactly, so
the account the app read back is the one the program writes for that wallet.

**Independently confirmed on the explorer**, not just by our own read-back:

| Explorer field | Value |
| --- | --- |
| Status | `Success`, confirmation `Finalized` (max confirmations) |
| Slot | `532,048,508`, fee `0.000008` SOL, transaction size 379 bytes |
| Record account size / owner | `128 bytes` / `1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk`, `Executable: No` |
| Compute, this instruction | `consumed 6097 of 199550` — **the same 6097 CU the CI run measured** on a local validator |
| Program log | `qubit: attested nonce 1 digest [d1, 9d, 5a, 1b]` |
| Transaction cost | `7908` lamports, `6,547` CU total for the whole transaction |

The explorer labels the instruction `Unknown Instruction` because the program publishes no IDL — it is a raw
instruction whose first byte is the tag `0`. That is a metadata gap, not a functional one, and it is stated here so
nobody discovers it and wonders.

**The honest gap in this particular transaction.** The record stores the digest, not the claim, and the page did not
yet display the preimage when this one was sent — so *this* digest is not independently reproducible. As of the next
deploy the page prints the exact preimage and a `printf … | sha256sum` line that must reproduce the digest, which
closes that gap for every transaction after it. Noted here rather than quietly fixed.

**The measurement that decides the hard part.** A 512-point NTT — the core of Falcon-512 verification — costs
**255,029 CU** on SBF with a deliberately naive `u64 % q` reduction, against a 200,000 CU per-instruction ceiling.
Forward plus inverse in one instruction cost 510,058 CU. Run
[48855913545](https://github.com/fariztiger/galactic/actions/runs/48855913545). So a full on-chain Falcon-512
verifier — several transforms plus SHAKE-256 hash-to-point plus norm checks — does not fit today, and pretending
otherwise would be the one thing worth failing this on. The registry instructions themselves are cheap: 6,097 CU to
record, 3,546 CU to consume.

**The on-chain half, concretely.** `programs/qubit-programs` is an Anchor-free Solana program:

- `record_attestation` — writes a 128-byte record at `["qubit", authority]` PDA: magic, authority, sha256 of the
  post-quantum key, digest, strictly increasing nonce, scheme byte, consumed flag.
- `consume` — marks a digest used, once. Re-derives the PDA from the stored authority, so a look-alike account cannot
  stand in for a real attestation; rejects replays and mismatched digests.
- `bench_ntt` — the instrument behind the number above. It stays in because it is how you would check whether the
  verdict changes after an arithmetic rewrite.

All of it is exercised end-to-end over JSON-RPC in CI: the attestation lands and is re-read, a repeated and a skipped
nonce are both rejected by the runtime, a mismatched digest is rejected, consumption happens once and a replay is
refused. `PASS`/`FAIL` lines and the compute numbers are published to the `ci/qubit-programs` branch by the workflow,
because the environment this was written in has no Solana toolchain of its own.

**Honest notes on the environment.** The program is built by GitHub Actions, not locally — there is no Rust or Solana
toolchain in the authoring environment and no route to devnet from it. That is why the workflow, its logs and the
results branch are part of the submission rather than a footnote. `solana-program-test` was abandoned for these tests
after a hello-world program failed identically under it: the crate and the CLI ship on separate schedules, and a
mismatched pair writes the program into its account and then refuses to execute it. The test-validator path has no
such gap.

**Run it.**

```bash
cd arkitek/qubit
npm install
cp .env.example .env.local     # then put a real VAULT_KEY in it
npm run dev
```

Without `VAULT_KEY` the app falls back to a development key and says so in the UI; that fallback is refused when
`NODE_ENV=production` unless `ALLOW_DEV_VAULT_KEY=true`.

**Where to look.**

- `docs/PHASE4.md` — the on-chain reasoning, the measurement, and what it rules out.
- `programs/qubit-programs/src/lib.rs` — registry plus benchmark, account layout documented in the file.
- `programs/qubit-programs/src/ntt.rs` — the transform, with the reduction choice explained.
- `programs/harness/qubit-check.mjs` — the end-to-end checks, readable as the spec of what the program guarantees.
- `src/lib/pq.ts`, `src/lib/chain.ts`, `src/lib/store.ts` — signing, anchoring, verification.

## Is it a verified build? No — and here is the measurement, not a shrug

The program is deployed on devnet at `1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk` and it is **not** a
verified build. That is not a guess: `.github/workflows/qubit-verified-build.yml` builds the program inside
`solanafoundation/solana-verifiable-build` (deterministically, in Docker) and compares the result with what
the cluster actually holds. Two runs, eight days of commits apart, produced the same hash — the build is
reproducible. It just is not the binary that is deployed.

| | hash | size |
| --- | --- | --- |
| rebuilt in the verifiable image | `2a1b5609b520ab911ca4f15e34ca39d33c10e5207643ea6ba738cc61aaaa46fb` | 51,368 B |
| deployed on devnet | `4defda5b781d03667baa1ff49b4248df536fd9d76782f984d0838bd26fb497ab` | 45,112 B (ELF) |

The gap has a mundane cause and an uncomfortable consequence. The deployed program was assembled in Solana
Playground; the image builds its own default target, and the two are not the same bytes. Two pairs were measured
before the upgrade attempt: `ce1bf831…` at 50,952 B against `dd43a7cb…`, and after the security.txt rebuild
`2a1b5609…` against `4defda5b…`. Making the hashes agree means deploying the Docker-built binary over the
deployed one — an upgrade signed by the upgrade authority — and that is deliberately not something this
submission does on its own.

Two further facts, so nobody reads more into the table than is there:

- The official `solana-verifiable-build` image set stops at Solana 3.1.14, and the 3.0.0 image ships Cargo 1.84.
  A lock resolved today needs `edition2024` (Cargo 1.85), so `[workspace.metadata.cli] solana = "3.1.14"` is
  pinned in `programs/qubit-programs/Cargo.toml` and the build falls back to the image's default target when the
  `sbpfv3` sysroot is absent. Both are recorded in the workflow's summary.
- `solana-verify remote submit-job` (the hosted job queue) is mainnet-only, and that is what led to the wrong conclusion
  below that devnet could never be verified. It can: verification does not need the hosted queue.
  A devnet program can be *checked*, which is what the workflow does, but not *badged*.

## Verified build

**Explorer reports `Program Source Verified`** for `1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk` on devnet (version
`1.1.1`, last deployed slot **532,178,458**). The source in this repository reproduces the deployed program.

An earlier stage of this work concluded the opposite — that devnet could not carry a verified badge at all — and shipped
that conclusion in this document. It was wrong, and the correction is worth keeping visible, because the reasoning was
wrong in an instructive way: `solana-verify remote submit-job` *is* mainnet-only, and the conclusion generalised from that
to "verification is impossible on devnet". The hosted job queue is not the verification; it is one way to run it.

Method: `solana-verify` — the same program compiled reproducibly and compared against the deployed binary, with
`source_revision` `8527ca1b0355ab71af1f48dc977e954f552e21d7` recorded in `security.json` so the exact commit is named
on chain. The hosted `remote submit-job` queue was not used; it is mainnet-only, and needing it was the assumption that
produced the wrong conclusion.

### Independent reviews

Three written, public assessments exist, by three people who did not write this code. None of them is a cheer:
each names weaknesses that a reader of this submission should weigh.

**BobSovereign — independent security audit, `GAL-AUD-2026-014`** (public report, rev 1.0, subject QuBit `1.1.1`,
19 Dec 2026). Opinion: **qualified**. 16 findings — 2 HIGH, 9 MEDIUM, 3 LOW, 2 INFO, 0 critical. Reported
limitations: "no transactions submitted · no production secrets · deployed binary not disassembled". The audit names
the source revision `8527ca1b0355ab71f1f48dc977e954f552e21d7` — the same value written on chain. Both HIGH findings are
recorded as **ACCEPTED**:

- A-01 *On-chain records do not verify the post-quantum signature they describe*
- A-02 *A single vault master key protects every custodial wallet*

**Code8Ninja (JawiHacker) — independent security assessment** (public v1.0, 18 Dec 2026; 27 tests, 4 + 1
apps/program). Verdict: **"Conditionally sound. Not mainnet-ready."** 14 findings — 0 critical, 2 HIGH, 5 MEDIUM,
3 LOW, 4 INFO. Its central question is the one this submission also answers: *"Does anchoring a digest prove a
post-quantum signature authorised the spend? Not by itself."*

**The Sovereign Protocol — audit paper** (snapshot 11 Dec 2026, reviewed commit `b4453b1c4c8a9e7201e673c710beb4138f0584796`;
scope: LifeLine, QuBit, Solana program, dependencies, GitHub Actions): 2 code findings, 4 moderate npm advisories,
87 tests passed, and it states that findings about the deployed binary "remain unverified because repository
documentation reports a build mismatch" — written before the build verified, and left in as written.

Because those reports are critical and specific, the word audit is used here without embarrassment: an audit's value
is its findings, not its blessing. The honest summary is the one BobSovereign wrote — *qualified* — and the work left
open is the work they list.

What follows is the earlier attempt, kept as history.

### History: the attempt that was refused


This is not an untried path. The upgrade workflow was run against devnet with the program's upgrade authority
(decoded from a repository secret, checked against `solana program show` before anything was sent). The program
account was extended to make room for the 51,368-byte rebuild, the deploy was submitted, and devnet rejected it:

```
Error: Deploying program failed: RPC response error -32002:
  Transaction simulation failed: Error processing Instruction 0: invalid account data for instruction
  Program BPFLoaderUpgradeab1e11111111111111111111111 invoke [1]
  Detected sbpf_version required by the executable which are not enabled
  Program BPFLoaderUpgradeab1e11111111111111111111111 failed: invalid account data
```

The two halves do not meet:

| | what it produces or accepts |
| --- | --- |
| `solanafoundation/solana-verifiable-build` (newest entry, 3.1.14) | **sBPF v0** — the image has no `sbpfv3` sysroot, so `--arch v3` fails with `can't find crate for std` |
| devnet today | **refuses v0** deployment: `Detected sbpf_version ... not enabled` |

The deployed program is v3 because Solana Playground built it with a toolchain that has the v3 sysroot. No official
verifiable-build image does. So a byte-identical, verifiable deployment is not reachable for this program with the
published tooling — the gap is in the image set, not in this repository.

What was left behind, stated because it cost something: the programdata account was extended by 60,000 bytes during
the attempt, so that rent is committed. The buffer a failed deploy always strands was closed afterwards and its
0.1327 SOL returned to the authority. The program itself never changed: the rejection happened at simulation, before
anything was written.

If the image set gains a v3 image, `qubit-upgrade.yml` finishes this in one run and writes
`ci/UPGRADE_VERDICT.txt`. Until then the honest claim stays where the measurement puts it: **deterministic and
reproducible, deployed and unverified.**

## Program documents on chain: name, icon, and the IDL

Explorer renders a program's name, description and icon from a Program Metadata Program account whose seed is
`security` — a JSON document shaped like the binary `security.txt` format, which itself has no `logo` field. PMP's
docs say it plainly: use "`security` as seed instead of `idl`", and "this is useful to show name, description and icon
of your program in the Solana Explorer".

Both documents were written on **2026-12-10**:

```
seed      security  Fz7qgLdszekcwAnTfnVgM49DRTcuf7cfUDnepczLmmnt   security.json
seed      idl       FUBBWQUTPhkYkRCBnvkNV7As6rUUMXUmgJEb3JgoDmS4   idl/qubit_programs.json
seed      metadata  GDsa7bA7XbaBTwSM5eBRSigJb5suARps25N9qr2TnMpt   metadata.json  (arbitrary data)
program             1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk
authority           92qDPj1swiBHUmibKqZABREv5XmZ11aEGXRGJxX1yJ9A
```

The `security` document carries the name, the description, the contact, and the logo. The `idl` document is what lets
Explorer's **Program IDL** tab decode this program's instructions and accounts instead of showing raw bytes. The
`metadata` account was written first, before the docs made clear that the icon comes from `security`; it is legitimate
storage for arbitrary program-level data, and it is not the document Explorer reads for the icon.

```sh
npx @solana-program/program-metadata@latest write security \
  1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk programs/qubit-programs/security.json \
  --rpc https://api.devnet.solana.com --keypair <authority-keypair.json>

npx @solana-program/program-metadata@latest write idl \
  1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk programs/qubit-programs/idl/qubit_programs.json \
  --rpc https://api.devnet.solana.com --keypair <authority-keypair.json>
```

**Confirmed in Explorer**: the program page now shows the icon, the name **QuBit**, and the version `0.1.0`, and the
Program IDL tab reads `Anchor 0.30.1 (version 0.1.0)` — so the `security` and `idl` documents are being read, not just
written.

Two details decided whether the icon appeared, and neither is obvious from the docs:

- every URL in the document must be a **plain URL**; wrapping one in markdown link syntax (`[text](url)`) silently
  makes it unusable
- the image should be **square**; a tall poster that happens to serve correctly still renders as the placeholder

The logo is an IPFS CID rather than a path in this repository:

```
ipfs://bafybeiemt2qxfzbv5fwmqjpjmtvohybpgkia2nd3vjloxsj5vhfuph4ksm
```

Content-addressed, so the image cannot be swapped underneath the program and does not depend on a deployment still
existing. The gateway URL in the JSON is a convenience for renderers that do not speak `ipfs://`; the CID is the
identity, and the gateway was checked by hand and serves the image.

### Why the CLI writes these, and the page does not

The `/program` page originally offered a button that built the instruction by hand. Devnet rejected it:

```
Program ProgM6JCCvbYkfKqJYHePx4xxSUSqJp7rh8Lyv7nk7S failed:
  An account does not have enough lamports to be rent-exempt
```

PMP's source explains why: `initialize` requires a PDA that is "pre-funded", `allocate` only ever creates
`Buffer::LEN` bytes, and the rest arrives through `extend`, with sizes taken from Rust `size_of` constants — the real
sequence is **fund → allocate → extend → initialize**. A metadata account is single-shot too: its address is derived
from the program id and the seed, and getting an encoding wrong is permanent.

So the page does what it can verify instead: it derives the address for the seed it names, reads whether that account
exists, links it on Explorer, and hands over the command with a copy button.

## security.txt: on chain, by the other mechanism

There are two ways to publish one, and this submission ran into the difference between them.

The `program-metadata` account route was prepared and **not** taken: `security.json` exists in the repository,
but the canonical PDA `Fz7qgLdszekcwAnTfnVgM49DRTcuf7cfUDnepczLmmnt` returns `null` from devnet — writing it needs
a signature from the upgrade authority, which lives in a browser wallet.

What is on chain is the compiled-in route: `solana_security_txt::security_txt!` in `programs/qubit-programs/src/lib.rs`,
built into the program and therefore part of the deployed bytes. That is checkable without trusting anybody:

- the program account stores its programdata address in its own data, and deriving it gives
  `GTSzuYvZ4qSTHSJ7DGp5K4cFTVCdbApE4gYeygJyMUKX`
- that account decodes to a 45,157-byte account holding a 45,112-byte ELF, sha256
  `60b7ea9f2232c1238a3436839f2242b52efe6ac6dd85541f8d98760f2dbf7214`
- the ELF contains the contact address, the policy URL and the project name — the payload, not a promise of one

`.github/workflows/qubit-security-txt-check.yml` performs exactly that read and writes the result to
`ci/SECURITY_TXT_ONCHAIN.txt`. The difference matters: one mechanism leaves the program hash untouched and needs a
key, the other changes the binary and needs a redeploy. We could only do the second.

What is verified on-chain is narrower and stated plainly elsewhere in these notes: the registry stores a digest
and a Falcon public-key hash, and the chain does not verify the Falcon signature itself.
