# Deploy QuBit on Solana Playground

This folder exists for one job: getting the program onto **devnet** from a browser, so the submission has a program id
anyone can look up instead of a promise. The program here is a byte-for-byte copy of `../qubit-programs/src` (CI diffs
them on every push so they cannot drift); the only difference is that the Cargo.toml drops dev-dependencies and release
tuning, because Playground builds and deploys in a sandbox.

`https://beta.solpg.io`

---

## 1. Create the project

**Option A — paste (works today, two files):**

1. *Create a new project* → name it `qubit` → framework **Native (Rust)** → Create.
2. Open `src/lib.rs`, delete everything, paste `playground/src/lib.rs` from this repo.
3. Create a new file `src/ntt.rs` (the `+` next to `src`), paste `playground/src/ntt.rs`.
4. Leave `Cargo.toml` alone unless the build complains about the `solana-program` version — if it does, set it to
   whatever version the template's own `Cargo.toml` had.

**Option B — import (after this folder is on `main`):**

Project → *Import from GitHub* → `fariztiger/galactic`, framework **Native**, path
`arkitek/qubit/programs/playground`.

---

## 2. Connect a wallet and get devnet SOL

Bottom-left *Not connected* → save the keypair file (that wallet becomes the program's **upgrade authority** — keep the
file) → Continue. Then in the Playground terminal:

```text
solana airdrop 2
solana balance
```

If the faucet rate-limits you, use https://faucet.solana.com with the same address. Deployment needs roughly
**0.3 SOL** of rent for a ~42 KB program; 2 SOL is plenty.

---

## 3. Build — then do not click Deploy

**Build** works. **Deploy** cannot: Playground compiles with `anchor-cli 1.1.2`, the Solana 3.1 generation, which emits
sBPF **v0**, and devnet has refused v0 since SIMD-0500 activated. Every attempt ends the same way:

```text
Process error: Simulation failed
  Detected sbpf_version required by the executable which are not enabled
```

The terminal cannot rescue it either: it is a restricted REPL with no `curl`, `wget` or `python3`, so a v3 build cannot
be fetched into it, and `setting get` lists editor, connection and wallet keys only — there is no toolchain version to
change. `experimental.unstable` swaps in a build server that does not answer.

Each failed attempt still costs lamports, so stop after the first one.

## 3b. Deploy the binary CI already built

The program is built correctly in GitHub Actions (Agave 4.5, `cargo-build-sbf --arch v3`, `Flags: 0x3`), and published
to the `ci/qubit-programs` branch. The browser can deploy *that* file:

1. Create `client.ts` in the file panel and paste `client/deploy-devnet.ts` from this folder.
2. Run it: `run` in the terminal, or the Run button in the editor.
3. It fetches the published binary and checks its sha256 against the hash CI recorded, writes it into an upgradeable
   loader buffer (~46 transactions), and calls `DeployWithMaxDataLen`.
4. It ends with:

```text
buffer verified byte-for-byte
PROGRAM_ID=<address>
executable: true
```

Roughly 0.3 SOL of rent, and 1–3 minutes. The script is resumable: if a transaction times out, running it again
continues the same buffer instead of paying for a new one.

**What this submission deployed:**

```text
1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk
https://explorer.solana.com/address/1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk?cluster=devnet
```

The id lives in exactly one place in the app: `DEPLOYED_PROGRAM_ID` in `src/lib/registry.ts` (or `QUBIT_PROGRAM_ID` in
the environment). A native program has no IDL and no `declare_id!` — `src/lib/registry.ts` is the client side of the
wire format, and `test/registry.test.ts` pins it.

---

## 4. Optional — prove it from the Playground terminal

Once deployed, a record can be created and read back without any local setup. The Playground's client file
(`client.ts`) is a browser script: `web3.js` is already available there.

- PDA seeds: `["qubit", authority]` under the program id
- `record_attestation` data: `0x00 ‖ digest[32] ‖ nonce(u64 LE) ‖ scheme(1) ‖ sha256(pq_key)[32]`, accounts:
  record (writable), authority (signer, writable), system program
- `consume` data: `0x01 ‖ digest[32]`, accounts: record (writable), payer (signer)
- `bench_ntt` data: `0x02 ‖ root(u64 LE)`

The same sequences, with assertions, already run in CI (`../harness/qubit-check.mjs`) — that file is the spec if
anything looks off.

---

## What this does and does not prove

Deploying here proves the program builds and runs on a public cluster, with a program id anyone can check. It does
**not** make the chain verify a Falcon-512 signature: that was measured at 255,029 CU per NTT against a 200,000 CU
ceiling, and it does not fit. The registry is what gets deployed — attestation exists, belongs to the wallet, and
cannot be replayed — and `docs/PHASE4.md` says so in the same breath as the number.
