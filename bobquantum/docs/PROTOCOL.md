# BobQuantum recovery protocol, v1

Normative. Everything here is checked by the test suite. Integers are little-endian, text is UTF-8, and hashes are SHA-256.

Two things must be said before the bytes:

1. **This is the client half.** Solana's native recovery-key program is targeted for Q1 2027 and is not specified in public detail yet. Where this document makes a choice the network has not, it says so.
2. **The Falcon framing is a BobQuantum convention**, not a standard. Interoperability with another implementation depends on reproducing it exactly.

---

## 1. Scheme codes

Permanent. Never renumber — accounts on chain store these bytes.

| Code | Scheme | Family |
|---|---|---|
| 0 | Ed25519 (authority only, never a slot) | classical |
| 1 | falcon-512 | lattice |
| 2 | ml-dsa-44 | lattice |
| 3 | slh-dsa-sha2-128s | hash-based |
| 4 | falcon-1024 | lattice |
| 5 | ml-dsa-65 | lattice |
| 6 | ml-dsa-87 | lattice |
| 7 | slh-dsa-sha2-128f | hash-based |

Codes 0–3 match the three schemes named in Solana's published plan, so accounts written by the Lifeline reference app decode unchanged.

## 2. Domain separation

Every signature is bound to a domain tag. The mechanism differs by standard:

| Scheme | Mechanism |
|---|---|
| ML-DSA | FIPS 204 `context`, ≤ 255 bytes |
| SLH-DSA | FIPS 205 `context`, ≤ 255 bytes |
| Falcon | `frame(domain, message) = u32le(len(domain)) ‖ domain ‖ message` |

The default domain is `BobQuantum:client-signature:v1` (25 bytes). It is identical to the 0.1.0 alpha so that signatures made then still verify; changing it is a breaking change, because a signature is only valid under one domain.

Falcon framing: prepend the domain's length as a 4-byte little-endian integer, then the domain, then the message. Length-prefixing makes the encoding injective — without it, `domain="ab", message="c"` and `domain="a", message="bc"` would collide.

## 3. Signed messages

The message is the thing the user approves. It is text so the wallet can display it, and it is signed verbatim — no whitespace normalisation, no key sorting, no trailing newline.

### 3.1 Registration

```
bobquantum/v1/register-slot
cluster=<cluster>
program=<program id, base58>
authority=<current authority, base58>
scheme=<scheme id>
pq_key=<base58(sha256(public key))>
nonce=<16 random bytes, lowercase hex>
issued_at=<unix seconds>
expires_at=<unix seconds>
```

### 3.2 Recovery

```
bobquantum/v1/recover-authority
cluster=<cluster>
program=<program id, base58>
authority=<current authority, base58>
new_authority=<destination authority, base58>
scheme=<scheme id>
slot=<slot index, decimal>
nonce=<16 random bytes, lowercase hex>
issued_at=<unix seconds>
expires_at=<unix seconds>
reason=<free text, single line>
```

Rules for both:

- Field order is fixed and part of the protocol.
- Line 1 binds protocol tag *and* instruction, so a registration signature can never be replayed as a recovery.
- `pq_key` commits to the key by hash. The full public key is 897–2,592 bytes and does not belong in a message a human reads.
- The message is re-derived by the verifier and compared byte for byte with what was signed. A mismatch is a failure, not a warning.

The tag is a parameter (`protocolTag`), not a constant: the Lifeline app uses `lifeline/v1` for the same shape of message.

## 4. Instructions

Discriminator byte values are permanent.

### 4.1 RegisterSlot (0)

```
u8   version = 1
u8   instruction = 0
u8   scheme code
u16  public key length
     public key
u16  signature length
     signature            (proof of possession over the §3.1 message)
u8[16] nonce
i64  issued_at
i64  expires_at
```

Total: `39 + |pk| + |sig|` bytes.

### 4.2 RecoverAuthority (1)

```
u8   version = 1
u8   instruction = 1
u8   scheme code
u8   slot index
u16  signature length
     signature            (over the §3.2 message)
u8[16] nonce
i64  issued_at
i64  expires_at
u8[32] new authority
```

Total: `70 + |sig|` bytes.

**Note what is absent: the public key.** Recovery verifies against the key already committed in the account, never one supplied with the transaction. A transaction that supplied its own key would let an attacker point the check at a key they control.

Decoders reject trailing bytes.

## 5. Account layout

```
u8    version = 1
u8    bump
u8    slot count (0..4)
u8    flags (bit 0 = rotated)
u8[32] authority
      slots, packed in order:
        u8    scheme code
        u8    status (0 active, 1 used, 2 retired)
        u16   public key length
              public key
        u8[32] sha256(public key)
        u8[16] nonce
        i64   registered_at
        i64   reserved (0)
        i64   last_used_at
```

Header is 36 bytes; each slot is `76 + |pk|` bytes (1 + 1 + 2 + |pk| + 32 + 16 + 8 + 8 + 8). `decodeAccount` verifies every stored commitment against its key and throws if they disagree, so an account cannot be decoded into a state a program would never have written.

`rentExemptLamports(dataSize) = (dataSize + 128) × 6960`, the two-year rent-exemption constant.

A slot is never deleted: `used` records that it performed a rescue, `retired` that the owner gave it up. Capacity is four.

## 6. Transaction budgets

| Constant | Value | Meaning |
|---|---|---|
| `TRANSACTION_OVERHEAD` | 201 | 1 sig count + 64 signature + 3 header + 96 keys + 32 blockhash + 1 ix count + 3 program/account index bytes + 2 account indices |
| Legacy ceiling | 1,232 | without transaction v1 |
| v1 ceiling | 4,096 | live since 15 Sep 2026 |

```
compact_u16(n) = 1 byte if n < 0x80, 2 if n < 0x4000, 3 otherwise
transaction_size(data) = 201 + compact_u16(|data|) + |data|
```

The PQ signature travels in instruction data, so the only *transaction* signature is the fee payer's Ed25519. That is what allows any sponsor or relayer to submit a recovery for an account whose owner has lost their device.

Measured footprints (maxima):

| Scheme | register | recover | verdict |
|---|---|---|---|
| falcon-512 | 1,805 | 939 | recover fits legacy |
| falcon-1024 | 3,315 | 1,553 | both need v1 |
| ml-dsa-44 | 3,974 | 2,693 | both need v1 |
| ml-dsa-65 | 5,503 | 3,582 | register does not fit |
| ml-dsa-87 | 7,461 | 4,900 | neither fits |
| slh-dsa-sha2-128s | 8,130 | 8,129 | neither fits |
| slh-dsa-sha2-128f | 17,363 | 17,362 | neither fits |

A signature that does not fit one transaction needs chunked verification. That changes the program interface (a partial-signature account, or an aggregator), not the wallet, so it is out of scope for v1 — and the readiness scanner reports such a slot as covering the account "in principle, not yet in one transaction".

## 7. Rules

### 7.1 Registration

1. **Domain separation** — the message's first line is `<tag>/register-slot`.
2. **Message binding** — the message equals the re-derived encoding of the fields.
3. **Current authority signed** — a valid Ed25519 signature from the account authority.
4. **Proof of possession** — the registered key signed the same message, so a public key cannot be squatted.
5. **Scheme accepted** — the network has not withdrawn it.
6. **Freshness** — `issued_at ≤ now + 60`, `now − issued_at ≤ max_intent_age` (900 s), `expires_at > now`.
7. **No live slot for this scheme** — replacing an active slot requires an explicit retire, so one compromised signature cannot evict a good backup.
8. **Capacity** — fewer than four slots.

### 7.2 Recovery

1. **Domain separation** — first line is `<tag>/recover-authority`.
2. **Message binding** — as above.
3. **Slot exists and is active** — `used` and `retired` fail; one key, one rescue.
4. **Scheme still accepted** — a withdrawn scheme cannot authorise anything.
5. **PQ signature** — verified against the committed key.
6. **Nonce unused** — replays are payable by anyone, so this is load-bearing.
7. **Freshness** — as above.
8. **Destination valid and distinct** — 32-byte base58 key, not the current authority.
9. **Classical guard** — *guarded mode only*: a valid Ed25519 signature from the authority. In emergency mode (Ed25519 withdrawn) this rule is **bypassed and reported as bypassed**; requiring a signature under a broken scheme would make every account unrecoverable by construction.

## 8. Modes

| Ed25519 health | Mode | Guard rule |
|---|---|---|
| healthy / deprecated | guarded | required |
| broken | emergency | bypassed, reported |

A report never silently drops a rule. `requireValid(report)` throws `RuleError` listing the failed labels.

## 9. Limits of this specification

- No on-chain program, no CPI interface, no instruction accounts. `PROGRAM_ID` is `base58(sha256("bobquantum.recovery.program.v1"))`, a deterministic placeholder.
- No multi-signature or threshold recovery. A multisig would register one slot per signer and require `k` of them; the rule engine here verifies one signature at a time.
- No privacy construction. Signatures are linkable to accounts by construction; confidential transfers are a separate problem.
- Intent freshness assumes a trusted local clock; on-chain enforcement would use a slot height instead.
