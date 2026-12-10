# Lifeline protocol v1 — byte-level specification

This is the normative document for what the app does. `src/lib/protocol.ts` implements it and
`tests/protocol.test.ts` pins every offset and size. The goal is that a reviewer can check the format
by hand and that the eventual native program can be written against it without guessing.

```
cluster        devnet
program id     base58(sha256("lifeline.pq.recovery.program.v1"))   ← placeholder
protocol       1
```

Replace the program id with the deployed address when the native program ships; the derived value is
stable only so receipts and fixtures stay comparable across runs.

---

## 1. Canonical signing messages

Signatures are over the **UTF-8 bytes of these exact strings**, with `\n` separators and no trailing
newline. Field order is fixed by the spec rather than sorted at runtime, and the first line binds
protocol version *and* instruction, so a registration signature can never be replayed as a recovery.

### register-slot

```
lifeline/v1/register-slot
cluster=<cluster>
program=<program id base58>
authority=<authority base58>
scheme=<falcon-512 | ml-dsa-44 | slh-dsa-128s>
pq_key=<base58(sha256(public key))>
nonce=<32 hex chars, 16 bytes>
issued_at=<unix seconds>
expires_at=<unix seconds>
```

Signed twice: Ed25519 by the current authority, and by the new PQ key (proof of possession).

### recover-authority

```
lifeline/v1/recover-authority
cluster=<cluster>
program=<program id base58>
authority=<current authority base58>
new_authority=<destination base58>
scheme=<scheme>
slot=<slot index, decimal>
nonce=<32 hex chars>
issued_at=<unix seconds>
expires_at=<unix seconds>
reason=<free text, no newlines>
```

Signed by the PQ key of the chosen slot, and — **only while the network still accepts Ed25519** — by
the current authority.

### Why plain text

A signature is worthless if the signer cannot read what they approve. The message is displayed
verbatim on the receipt screen, and the verifier re-derives it from the instruction fields and
compares byte for byte (rule 2), so a caller cannot present a signature over one message alongside
fields describing another.

---

## 2. Instruction data

Little-endian throughout. `u16` lengths prefix every variable field.

### RegisterSlot — discriminator `0`

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | `version` = 1 |
| 1 | 1 | `instruction` = 0 |
| 2 | 1 | `scheme` code |
| 3 | 2 | `pk_len` |
| 5 | `pk_len` | `public_key` |
| 5+pk | 2 | `sig_len` |
| 7+pk | `sig_len` | `proof_of_possession` |
| 7+pk+sig | 16 | `nonce` |
| 23+pk+sig | 8 | `issued_at` |
| 31+pk+sig | 8 | `expires_at` |

Total = `39 + pk_len + sig_len`.

### RecoverAuthority — discriminator `1`

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | `version` = 1 |
| 1 | 1 | `instruction` = 1 |
| 2 | 1 | `scheme` code |
| 3 | 1 | `slot_index` |
| 4 | 2 | `sig_len` |
| 6 | `sig_len` | `recovery_signature` |
| 6+sig | 16 | `nonce` |
| 22+sig | 8 | `issued_at` |
| 30+sig | 8 | `expires_at` |
| 38+sig | 32 | `new_authority` |

Total = `70 + sig_len`.

Note what is *absent*: the public key. Recovery verifies against the key already committed in the
account, never against one supplied with the transaction.

### Scheme and status codes

| Code | Scheme |
|---|---|
| 0 | ed25519 |
| 1 | falcon-512 |
| 2 | ml-dsa-44 |
| 3 | slh-dsa-128s |

| Code | Slot status |
|---|---|
| 0 | active |
| 1 | used (consumed by a recovery) |
| 2 | retired (by the owner) |

Codes are permanent. New schemes get new numbers; existing numbers are never reused.

---

## 3. Transaction size

A registration or recovery transaction has one Ed25519 signature (the fee payer), three account keys,
and one blockhash. The PQ signature travels in instruction data, so recovery can be submitted by any
fee payer — which is the point: when normal signing is broken, somebody else can still relay the
transaction. The cost is that replay protection is load-bearing.

```
size = 1 (sig count)
     + 64 (fee payer signature)
     + 3 (message header)
     + 96 (3 account keys)
     + 32 (blockhash)
     + 1 (instruction count)
     + 1 (program id index)
     + 1 (account index count) + 2 (account indexes)
     + compact_u16(data_len) + data_len
```

`compact_u16` is 1 byte below 128, 2 bytes below 16,384.

| Scheme | Register data | Register tx | Limit | Recover tx | Limit |
|---|---|---|---|---|---|
| Falcon-512 | 1,602 B | 1,805 B | v1 (4,096) | 939 B | legacy (1,232) |
| ML-DSA-44 | 3,771 B | 3,974 B | v1, 122 B spare | 2,693 B | v1 |
| SLH-DSA-128s | 7,927 B | 8,130 B | exceeds v1 → 3 txs | 8,129 B | exceeds v1 |

### SLH-DSA registration, the hard case

7,927 bytes of instruction data cannot be made to fit a 4,096-byte transaction by any encoding trick
— the payload is bigger than the ceiling. Two workable designs:

1. **Commit then reveal.** Transaction 1 writes `sha256(public_key ‖ nonce)` (43 bytes of data).
   Transactions 2..n stream the public key and signature into a staging buffer owned by the same
   registry account; the final instruction verifies the PoP and flips the slot to `active`. Three
   transactions at this size.
2. **Lazy PoP.** Register the key hash and verify proof of possession at *recovery* time instead. One
   transaction to register, but the slot is not proven when written — it can be squatted with any
   hash, and the recovery transaction then exceeds v1 anyway.

Option 1 is the honest one, and it is what the UI describes. Lifeline models the hash-based slot as
already committed so the rest of the flow stays uncomplicated, and labels the chunking explicitly in
**Readiness**.

---

## 4. Registry account layout

One account per secured identity, owned by the program. **Proposed** seeds:

```
["lifeline", authority_bytes, "v1"]
```

Fixed-offset layout so a client can verify it without a decoder:

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | `version` |
| 1 | 1 | `bump` |
| 2 | 1 | `slot_count` |
| 3 | 1 | `flags` — bit 0: authority has been rotated by a recovery |
| 4 | 32 | `authority` — the Ed25519 key the account was opened with |
| 36 | … | slots, in registration order |

### Slot

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | `scheme` code |
| 1 | 1 | `status` code |
| 2 | 2 | `pk_len` |
| 4 | `pk_len` | `public_key` |
| 4+pk | 32 | `sha256(public_key)` commitment |
| 36+pk | 16 | registration `nonce` |
| 52+pk | 8 | `registered_at` (i64) |
| 60+pk | 8 | `expires_at` (i64) — **always 0**: recovery keys do not expire |
| 68+pk | 8 | `last_used_at` (i64) |

Slot size = `76 + pk_len`.

| Slots | Account size | Rent-exempt |
|---|---|---|
| 0 | 36 B | 0.00114144 SOL |
| Falcon-512 | 1,009 B | 0.00791352 SOL |
| Falcon + ML-DSA | 2,397 B | 0.01757400 SOL |
| + SLH-DSA | 2,505 B | 0.01832568 SOL |
| All four | 3,893 B | 0.02798616 SOL |

Rent: `(data_size + 128) × 6,960` lamports, i.e. 3,480 lamports per byte-year over two years.

The `expires_at` field exists in the layout but is always zero. It is kept so a future version can
introduce expiring slots without a layout change — intention expiry is a transaction-level property,
not a slot property, and conflating the two would silently disarm working recovery keys.

---

## 5. Rule set (normative)

Reject if any `required` rule fails. Rules are evaluated in this order; `advisory` rules can fail
without rejecting.

| # | Rule | Instructions | On failure |
|---|---|---|---|
| 1 | Domain separation | both | reject |
| 2 | Message re-derived from fields matches | both | reject |
| 3 | Current authority Ed25519 signature valid | register | reject |
| 4 | Scheme not `broken` in network policy | both | reject |
| 5 | Proof of possession valid | register | reject |
| 6 | Freshness: `iat ≤ now + 60`, `now − iat ≤ 900`, `exp > now` | both | reject |
| 7 | No active slot for the same scheme | register | reject |
| 8 | `slot_count < 4` | register | reject |
| 9 | Slot exists and is `active` | recover | reject |
| 10 | Nonce unseen | recover | reject |
| 11 | Destination valid and `≠` current authority | recover | reject |
| 12 | Ed25519 signature present and valid | recover, classical accepted | reject |
| 12′ | Rule 12 skipped, marked `bypassed` | recover, classical withdrawn | — |

After a successful recovery: `authority := new_authority`, the consumed slot becomes `used` with
`last_used_at := iat`, the nonce is recorded as spent, `flags.bit0 := 1`, and other slots stay
`active` — they protect the account, not the key, so a re-key does not disarm them.

---

## 6. Open questions for the real program

These are the points where a production design needs a decision Lifeline cannot make on its own:

1. **Who pays rent**, and can a sponsor fund the registry account without gaining authority over it?
2. **Is scheme policy on-chain state** (a governance-controlled account) or a protocol constant? A
   client-side toggle is a rehearsal device, not a design.
3. **Can a genuine owner prove ownership after the break without having registered?** The plan's
   answer is Ed25519-PoKoS. Lifeline deliberately does not claim to solve it.
4. **What happens to a slot registered under a scheme withdrawn mid-flight**, i.e. between intent
   signing and execution? Rule 4 re-checks at execution time, which seems right — confirm.
5. **Slot eviction.** Lifeline requires an explicit `retire` before re-registering a scheme. If
   governance can evict, it becomes a censorship surface.
