# QuBit — a Solana wallet with a post-quantum witness

QuBit is a devnet wallet where **every spend is signed twice**:

| Signature | Key | Where it is verified | What it buys you |
| --- | --- | --- | --- |
| **Ed25519** | BIP-39 phrase → `m/44'/501'/0'/0'` | Solana, on-chain | The transfer actually happens |
| **Falcon-512** | a separate lattice key pair, sealed at rest | This server, before it will submit | A record that still means something after Ed25519 is withdrawn |

The post-quantum half is not a badge. The server builds a canonical spend claim, signs it with the wallet's Falcon-512
secret, **verifies that signature**, and only then touches the network. If the attestation fails, nothing is signed and
nothing is sent.

This is Phase 1 and Phase 2 of the roadmap started from the two uploaded archives in `arkitek/` — see
[Relationship to the archives](#relationship-to-the-archives).

---

## Try the deployed one

<https://qubit-wallet-fawn.vercel.app/attest> → connect Phantom (Settings → Developer Settings → Testnet Mode on → **Solana Devnet**) → fund
the address from faucet.solana.com if it reads 0 → **Sign with Phantom**. You get back the 32-byte digest that landed in
the record account, the Falcon key hash, and explorer links. The signature is verified in your tab; the chain stores the
commitment, which is the honest version of the claim.

## Run it

```bash
cd arkitek/qubit
npm install
cp .env.example .env.local     # then put a real VAULT_KEY in it
npm run dev                    # http://localhost:3000
```

`VAULT_KEY` is a 64-character hex string (32 raw bytes). Without it the app falls back to a development key and says so
in the UI — that fallback is refused when `NODE_ENV=production` unless `ALLOW_DEV_VAULT_KEY=true`.

| Variable | Default | Notes |
| --- | --- | --- |
| `VAULT_KEY` | — | AES-256-GCM master key for sealed secrets. Required in production. |
| `SOLANA_CLUSTER` | `devnet` | `devnet` / `testnet` / `mainnet-beta` |
| `SOLANA_RPC_URL` | `https://api.<cluster>.solana.com` | Point it at your own RPC to avoid public rate limits |
| `SOLANA_COMMITMENT` | `confirmed` | or `finalized` |
| `SOLANA_TIMEOUT_MS` | `5000` | Per-RPC-call deadline |
| `SOLANA_CONFIRM_TIMEOUT_MS` | `20000` | How long to poll before giving up |
| `PGLITE_DIR` | `.pglite` | Embedded Postgres data directory |

First load creates a guest workspace automatically, so there is nothing to sign up for before the demo works.

### Try it

1. **Create wallet** — you get a real base58 Solana address (the phrase shown once is the same one Phantom would derive
   for that path) plus a fresh Falcon-512 key pair.
2. **Faucet** — asks devnet for 1 SOL. `ArrowDownLeft` on the wallet card.
3. **Send SOL** — the claim is attested, verified, then sent. The activity table shows two proofs per row: the Solana
   signature (linked to Explorer) and the Falcon-512 attestation.
4. **Attestation tab** — sign an arbitrary message with real Falcon-512 and watch the server verify it, plus a table of
   what each scheme costs a transaction.
5. **Anchor check** — on any confirmed row, press `check`: the app fetches the transaction from the RPC and compares the
   memo it finds with the digest it stored. `anchored` means both sides agree.

---

## What is real, and what is not

Being precise about this is the whole point of the project.

| Real | Detail |
| --- | --- |
| Address derivation | BIP-39 → SLIP-0010 Ed25519 → base58, Solana's default path, checked against `@noble/curves` |
| Post-quantum keys | Falcon-512 and ML-DSA-44 from `@noble/post-quantum` (FIPS 204 final / FN-DSA draft) |
| Attestations | Signed over canonical bytes, verified server-side before submission, re-verified on every page load |
| On-chain anchor | `sha256` of the attested claim rides in an SPL Memo on the transfer itself, and the app reads it back from the cluster before calling it anchored ([docs/PHASE4.md](docs/PHASE4.md)) |
| Transactions | Built with `@solana/web3.js`, signed with the wallet's seed, submitted and confirmed (polling, no WebSockets) |
| Balances | Read from the RPC on every load — never from a database column |
| Secret storage | AES-256-GCM, per-value IV, auth tag, key from `VAULT_KEY` |
| Passwords/sessions | scrypt hashes; sessions are SHA-256 token hashes with expiry |

| Not real (yet) | Honest description |
| --- | --- |
| Custody | This is a **custodial demo**: the server holds sealed keys so the demo can sign for you. A real wallet keeps them on the device. |
| On-chain PQ verification | The cluster records the digest, it does not check the Falcon signature — there is no post-quantum precompile. Rungs 4b/4c are designed and measured in [docs/PHASE4.md](docs/PHASE4.md). |
| Multisig / co-signers | Not in this build. The counter-based approval in the archives was removed rather than carried forward. |
| Durability | PGlite persists to `.pglite` locally; on a serverless host that directory is ephemeral. Swap to Neon/Supabase (`drizzle-orm/node-postgres`) and the schema is unchanged. |
| Accounts | Guest workspaces only. Real sign-up, e-mail verification, rate limits: not here yet. |

---

## Architecture

```
src/lib/keys.ts       BIP-39 → Ed25519 seed → address; Falcon key pair; attest/verify
src/lib/pq.ts         @noble implementations, canonical claim bytes
src/lib/footprint.ts  scheme metadata + transaction budget maths (client-safe, no node imports)
src/lib/chain.ts      the only file that imports web3: status, balance, send, airdrop, explorer links
src/lib/vault.ts      AES-256-GCM seal/open, scrypt, token hashes
src/lib/store.ts      session, wallet provisioning, spend = attest → persist → submit
src/db/               Drizzle over PGlite (embedded Postgres), idempotent schema bootstrap
src/app/api/          /api/workspace (actions) and /api/attest (signature lab)
```

Two design decisions worth knowing:

**Attest-then-send.** The transaction row is written *before* the network is called. A dead RPC therefore leaves an
attested, retryable row instead of losing the spend — the UI shows it as pending with a `retry` action, and balances show
`—` rather than a stale number.

**Poll, don't subscribe.** Confirmation uses `getSignatureStatuses` with a deadline. WebSocket subscriptions do not
survive a serverless request, and a silent reconnect loop is worse than a timeout.

### Why Falcon-512 and not ML-DSA-65

ML-DSA-65 is what most post-quantum wallets advertise, and its 3,309-byte signature cannot ride in a legacy Solana
transaction (1,232 bytes) at all. Falcon-512's 666-byte signature fits with room to spare. The Attestation tab shows the
arithmetic for all four schemes; the numbers come from the modules `bobquantum` ships.

---

## Tests

```bash
npm test        # 27 tests, node:test via tsx
npm run typecheck
```

The chain tests run against a JSON-RPC stub in-process: they submit a real signed transaction, then parse the wire bytes
back to assert the fee payer, recipient, lamport amount and signature are correct, and separately assert that an
unreachable RPC surfaces as `RpcUnavailable` rather than a crash. This sandbox cannot reach `api.devnet.solana.com`, so
"devnet works" is the one claim this repository does not make — verify it from your own machine.

---

## Relationship to the archives

`arkitek/post-quantum-solana-wallet-application.zip` was a mock: signatures were `randomBytes(32).toString("hex")`, keys
were `"pq_" + randomBytes(24)`, there was no cryptography at all.
`arkitek/post-quantum-solana-wallet-application (1).zip` was its rewrite: real ML-DSA-65 signing, but a simulated chain —
random addresses unrelated to the keys, balances in a `doublePrecision` column, multisig approvals that re-signed with a
single wallet key.

Both archives are untouched. This app is that second version taken the rest of the way: keys derived from phrases, a real
Falcon-512 witness, real devnet transactions, no fabricated key material anywhere.

## Utilities

The footer surfaces the rest of the toolkit, because they are the same argument from different angles:

- **Lifeline** — pre-registering quantum-safe recovery keys against a Solana account, so an account is not defenceless
  when Ed25519 is withdrawn. Same track as QuBit. [Live demo](https://lifeline-pq.vercel.app)
- **bobquantum** — the readiness SDK and size arithmetic behind the Attestation tab's footprint table.

## Roadmap

- **Phase 3** — real co-signers (each with their own key pair) or Squads, replacing the deleted approval counter.
- **Phase 4a — done.** Attestation digests anchored in memo instructions and verified back from the cluster.
- **Phase 4b** — a registry program that enforces "attested first, consumed once" instead of merely recording it.
- **Phase 4c** — a Falcon-512 verifier program. Blocked on one measurement: the CU cost of a 512-point NTT inside SBF.
  The measurement plan and the fallback story are in [docs/PHASE4.md](docs/PHASE4.md).
- **Phase 5** — non-custodial: move keys into the browser (WebCrypto + IndexedDB), keep the server as a policy engine.
- Hardening: production Postgres, rate limiting, e-mail verification, CSRF tokens, audit log of every attestation.

MIT. Built for the same track as Lifeline: wallets and accounts, post-quantum signatures.

## Deploying somewhere other than Vercel

There is a `netlify.toml` at the repository root for exactly two reasons: Vercel's free plan caps deployment creations per day, and a submission should not
have a single point of hosting failure. Netlify builds with its Next.js runtime; base directory is `arkitek/qubit`, and three environment variables are
required:

| Variable | Value | Why |
| --- | --- | --- |
| `VAULT_KEY` | 64 hex chars | production refuses the development fallback |
| `SOLANA_CLUSTER` | `devnet` | |
| `PGLITE_DIR` | `memory://` | a function has no writable disk |

`/attest` and `/program` never call the server, so they work even if the database does not. `/` needs the API route; if PGlite cannot start in the function,
that page now says so on screen instead of rendering blank.

### security.txt

The deployed program carries a `security.txt` compiled in by `solana_security_txt` (see `SUBMISSION.md`).
`security.json` at the repository root is the *other* mechanism — a `program-metadata` account — and was never
written on chain: its canonical PDA returns `null`, because creating it needs an upgrade-authority signature. The
file is kept because the command that would use it is documented, not because it is live.

### Program metadata (icon)

`programs/qubit-programs/metadata.json` holds the program's name, logo and description for the Program Metadata
Program account that Explorer reads the icon from. The logo is an IPFS CID
(`bafybeiemt2qxfzbv5fwmqjpjmtvohybpgkia2nd3vjloxsj5vhfuph4ksm`), so the image is content-addressed rather than
tied to a repository path.

It is published with the official CLI, not by hand — the account must be pre-funded and sized before `initialize`,
and it can only be created once. See `SUBMISSION.md` for the command and for the attempt that established this.
