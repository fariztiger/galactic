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

## 3. Build, then deploy

Click **Build**. Expect a clean build — this is the same source that compiles to a 41,896-byte sBPF v3 binary in CI.

Click **Deploy**. When it finishes the terminal prints the program id, e.g.

```text
Program Id: 4itmqp7rg4WB6gcrsyFqP5mo3Pnt3UAyK3237BMSts5R
```

**Send that id back.** It goes three places:

- `declare_id!()` in the program, so the client and the chain agree on one address;
- the app's config, so `src/lib/chain.ts` sends a real `record_attestation` instead of the SPL Memo it uses today;
- this repo's docs, with the explorer link.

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
