/**
 * LIFELINE PROTOCOL v1 — wire format and canonical messages.
 *
 * This module is the normative part of the project. Everything the UI sends
 * through the simulator is produced here, byte for byte, so the demo double-
 * checks the spec rather than illustrating it.
 *
 * ---------------------------------------------------------------------------
 * Why a recovery key at all
 * ---------------------------------------------------------------------------
 * A Solana account's authority is an Ed25519 public key. Public keys are, by
 * definition, public — they sit in the account metadata forever. An adversary
 * with a cryptographically relevant quantum computer can therefore forge a
 * signature for *any* exposed Ed25519 key, and there is no "password" second
 * factor to fall back on. The only defence that works before the break happens
 * is to have already committed, on chain, to a different key that the attacker
 * does not have.
 *
 * That is what this protocol registers: for an authority, one or more slots
 * holding a post-quantum public key. If Ed25519 (or any single PQ scheme) is
 * withdrawn by the network, the holder can present a signature under a slot
 * that still stands and rotate the authority.
 *
 * ---------------------------------------------------------------------------
 * Threat model, stated plainly
 * ---------------------------------------------------------------------------
 * Assumed:
 *   - attacker can forge Ed25519 signatures (curve break / CRQC),
 *   - attacker can read all on-chain data,
 *   - attacker cannot forge signatures of at least one registered PQ scheme.
 * Not assumed:
 *   - that any *particular* PQ scheme survives. The 2023-2026 NIST process
 *     removed candidates late (SIKE, Rainbow); diversification is the point of
 *     multi-slot registration.
 * Out of scope:
 *   - device compromise of the PQ secret, phishing of the registration flow,
 *   - the classical (pre-break) account being drained by ordinary key theft.
 *
 * Registration itself happens *pre-break*, so it is authorised by an ordinary
 * Ed25519 signature from the authority. That is deliberate: post-break
 * migration of an already-compromised account needs Ed25519-PoKoS (a ZK proof
 * of ownership of seed-derived keys), which is a separate, larger primitive and
 * the subject of Anza's ed25519-pokos work. Lifeline covers the accounts that
 * register *before* they need to.
 */

import { sha256 } from '@noble/hashes/sha2.js';
import { base58Decode, base58Encode, concatBytes, utf8 } from './bytes';
import { SCHEME_CODE, type PqSchemeId, type SignSchemeId } from './schemes';

export const PROTOCOL_VERSION = 1;
export const CLUSTER = 'devnet' as const;

/**
 * Program id placeholder. Derived deterministically so it is stable across
 * runs; replace with the deployed program id when the native program ships.
 */
export const PROGRAM_ID = base58Encode(
  sha256(utf8('lifeline.pq.recovery.program.v1')),
);

/** Instruction discriminators. Never renumber. */
export const IX = {
  RegisterSlot: 0,
  RecoverAuthority: 1,
  RetireSlot: 2,
} as const;

/** Slot lifecycle. */
export type SlotStatus = 'active' | 'used' | 'retired';
export const SLOT_STATUS_CODE: Record<SlotStatus, number> = {
  active: 0,
  used: 1,
  retired: 2,
};

export const LEGACY_TX_LIMIT = 1232;
export const V1_TX_LIMIT = 4096;
/** Rent: (data_size + 128) * 6960 lamports (3480 lamports/byte-year * 2y). */
export const RENT_LAMPORTS_PER_BYTE_2Y = 6960;
export const LAMPORTS_PER_SOL = 1_000_000_000;

// ---------------------------------------------------------------------------
// Hashing helpers
// ---------------------------------------------------------------------------

export const sha256Bytes = (input: Uint8Array): Uint8Array => sha256(input);

/** Commitment to a PQ public key: base58(sha256(pubkey)). 32 bytes -> ~44 chars. */
export function pqKeyHash(publicKey: Uint8Array): string {
  return base58Encode(sha256(publicKey));
}

export function programIdBytes(): Uint8Array {
  return base58Decode(PROGRAM_ID);
}

// ---------------------------------------------------------------------------
// Canonical signing messages
// ---------------------------------------------------------------------------
// A flat, line-oriented, domain-separated text encoding. It is signed verbatim
// as UTF-8. Being readable matters: the point of the confirmation screen is
// that a human can check what they are authorising. Every field is fixed-width
// or self-delimiting, and the first line binds the protocol version and the
// instruction kind, so a registration signature can never be replayed as a
// recovery signature.

export interface RegisterIntent {
  authority: string;
  scheme: PqSchemeId;
  publicKey: Uint8Array;
  nonce: string; // 16-byte hex
  issuedAt: number;
  expiresAt: number;
  cluster?: string;
}

export interface RecoverIntent {
  authority: string; // the account being recovered (current authority)
  newAuthority: string;
  scheme: PqSchemeId;
  slotIndex: number;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  reason: string;
  cluster?: string;
}

export function registerMessage(intent: RegisterIntent): string {
  return [
    'lifeline/v1/register-slot',
    `cluster=${intent.cluster ?? CLUSTER}`,
    `program=${PROGRAM_ID}`,
    `authority=${intent.authority}`,
    `scheme=${intent.scheme}`,
    `pq_key=${pqKeyHash(intent.publicKey)}`,
    `nonce=${intent.nonce}`,
    `issued_at=${intent.issuedAt}`,
    `expires_at=${intent.expiresAt}`,
  ].join('\n');
}

export function recoverMessage(intent: RecoverIntent): string {
  return [
    'lifeline/v1/recover-authority',
    `cluster=${intent.cluster ?? CLUSTER}`,
    `program=${PROGRAM_ID}`,
    `authority=${intent.authority}`,
    `new_authority=${intent.newAuthority}`,
    `scheme=${intent.scheme}`,
    `slot=${intent.slotIndex}`,
    `nonce=${intent.nonce}`,
    `issued_at=${intent.issuedAt}`,
    `expires_at=${intent.expiresAt}`,
    `reason=${intent.reason}`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Instruction data encoding
// ---------------------------------------------------------------------------

class Writer {
  private parts: Uint8Array[] = [];
  u8(v: number): this {
    this.parts.push(new Uint8Array([v & 0xff]));
    return this;
  }
  u16(v: number): this {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v, true);
    this.parts.push(b);
    return this;
  }
  i64(v: number): this {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigInt64(0, BigInt(v), true);
    this.parts.push(b);
    return this;
  }
  bytes(v: Uint8Array): this {
    if (v.length > 0xffff) throw new Error('field too large for u16 length prefix');
    this.u16(v.length).parts.push(v);
    return this;
  }
  raw(v: Uint8Array): this {
    this.parts.push(v);
    return this;
  }
  finish(): Uint8Array {
    return concatBytes(...this.parts);
  }
}

export interface RegisterInstruction {
  scheme: PqSchemeId;
  publicKey: Uint8Array;
  signature: Uint8Array;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

/** Bytes handed to the program for `RegisterSlot`. */
export function encodeRegisterIx(ix: RegisterInstruction): Uint8Array {
  return new Writer()
    .u8(PROTOCOL_VERSION)
    .u8(IX.RegisterSlot)
    .u8(SCHEME_CODE[ix.scheme])
    .bytes(ix.publicKey)
    .bytes(ix.signature)
    .raw(hexFix(ix.nonce, 16))
    .i64(ix.issuedAt)
    .i64(ix.expiresAt)
    .finish();
}

export interface RecoverInstruction {
  scheme: PqSchemeId;
  slotIndex: number;
  signature: Uint8Array;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  newAuthority: Uint8Array;
}

/** Bytes handed to the program for `RecoverAuthority`. */
export function encodeRecoverIx(ix: RecoverInstruction): Uint8Array {
  return new Writer()
    .u8(PROTOCOL_VERSION)
    .u8(IX.RecoverAuthority)
    .u8(SCHEME_CODE[ix.scheme])
    .u8(ix.slotIndex)
    .bytes(ix.signature)
    .raw(hexFix(ix.nonce, 16))
    .i64(ix.issuedAt)
    .i64(ix.expiresAt)
    .raw(ix.newAuthority)
    .finish();
}

function hexFix(hex: string, len: number): Uint8Array {
  const clean = hex.padEnd(len * 2, '0').slice(0, len * 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Transaction footprint
// ---------------------------------------------------------------------------
// A recovery transaction is deliberately *not* signed by the authority: the PQ
// signature rides in instruction data, and any fee payer can submit it. That is
// what makes recovery possible after Ed25519 is refused — but it also means
// replay protection (nonce + expiry + slot status) is load-bearing, not
// decorative.

function compactU16Length(value: number): number {
  if (value < 0x80) return 1;
  if (value < 0x4000) return 2;
  return 3;
}

/**
 * Size of a legacy-wire transaction carrying one instruction with `dataLen`
 * bytes of payload: 1 signature (64 B, fee payer), 3 account keys, 1 blockhash.
 */
export function transactionSize(dataLen: number): number {
  const sigCount = 1;
  const signatures = 64;
  const header = 3;
  const accountKeys = 3 * 32;
  const blockhash = 32;
  const ixCount = 1;
  const programIdIndex = 1;
  const accountIndexCount = 1;
  const accountIndexes = 2;
  const dataLenPrefix = compactU16Length(dataLen);
  return (
    sigCount +
    signatures +
    header +
    accountKeys +
    blockhash +
    ixCount +
    programIdIndex +
    accountIndexCount +
    accountIndexes +
    dataLenPrefix +
    dataLen
  );
}

export type FootprintVerdict = 'legacy' | 'v1-only' | 'oversize';

export interface Footprint {
  instructionData: number;
  transaction: number;
  verdict: FootprintVerdict;
  /** Bytes over the v1 ceiling; 0 when it fits. */
  overflow: number;
  /** Number of transactions needed if chunked under v1. */
  chunks: number;
  /** Bytes of headroom under whichever limit applies. */
  headroom: number;
}

export function footprint(instructionData: number): Footprint {
  const tx = transactionSize(instructionData);
  const verdict: FootprintVerdict =
    tx <= LEGACY_TX_LIMIT ? 'legacy' : tx <= V1_TX_LIMIT ? 'v1-only' : 'oversize';
  const limit = verdict === 'legacy' ? LEGACY_TX_LIMIT : V1_TX_LIMIT;
  const chunks = verdict === 'oversize' ? Math.ceil(instructionData / (V1_TX_LIMIT - 200)) : 1;
  return {
    instructionData,
    transaction: tx,
    verdict,
    overflow: Math.max(0, tx - V1_TX_LIMIT),
    chunks,
    headroom: limit - tx,
  };
}

// ---------------------------------------------------------------------------
// Registry account layout
// ---------------------------------------------------------------------------
// The program writes one account per secured authority, owned by the program,
// with the authority's Ed25519 key as the seed (PDA). Layout is fixed-offset so
// that a client can verify it without a decoder library:
//
//   0      u8    version
//   1      u8    bump
//   2      u8    slot_count
//   3      u8    flags            bit0: authority has been rotated by recovery
//   4..36  [32]  authority        the Ed25519 key originally secured
//   36..   [n]   slots            in registration order
//
// slot:
//   0      u8    scheme code
//   1      u8    status code
//   2..4   u16le public key length
//   4..    [pk]  public key
//   ..     [32]  public key hash (sha256(pk))
//   ..     [16]  registration nonce
//   ..     8     registered_at  (i64le)
//   ..     8     expires_at     (i64le)
//   ..     8     last_used_at   (i64le, 0 if never)

export const ACCOUNT_HEADER_LEN = 36;

export function slotSize(publicKeyLen: number): number {
  return 1 + 1 + 2 + publicKeyLen + 32 + 16 + 8 + 8 + 8;
}

export function accountSize(publicKeyLens: number[]): number {
  return ACCOUNT_HEADER_LEN + publicKeyLens.reduce((sum, l) => sum + slotSize(l), 0);
}

export function rentExemptLamports(dataSize: number): number {
  return (dataSize + 128) * RENT_LAMPORTS_PER_BYTE_2Y;
}

export function formatSol(lamports: number): string {
  return `${(lamports / LAMPORTS_PER_SOL).toFixed(6)} SOL`;
}

export interface AccountSlotRecord {
  scheme: SignSchemeId;
  status: SlotStatus;
  publicKey: Uint8Array;
  /** When the slot was written. */
  registeredAt: number;
  /** When it was consumed by a recovery, 0 if never. */
  lastUsedAt: number;
}

export interface AccountRecord {
  version: number;
  bump: number;
  authority: Uint8Array;
  rotated: boolean;
  slots: AccountSlotRecord[];
}

export function encodeAccount(record: AccountRecord): Uint8Array {
  const slots = record.slots.map((slot) => {
    const hash = sha256(slot.publicKey);
    return concatBytes(
      new Uint8Array([SCHEME_CODE[slot.scheme], SLOT_STATUS_CODE[slot.status]]),
      u16(slot.publicKey.length),
      slot.publicKey,
      hash,
      nonceBytesForSlot(slot.publicKey),
      i64(slot.registeredAt),
      // Recovery slots do not expire: the key has to still work in five years.
      i64(0),
      i64(slot.lastUsedAt),
    );
  });
  const header = concatBytes(
    new Uint8Array([
      PROTOCOL_VERSION,
      255,
      slots.length,
      record.rotated ? 1 : 0,
    ]),
    record.authority,
  );
  return concatBytes(header, ...slots);
}

function u16(v: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v, true);
  return b;
}

function i64(v: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, BigInt(v), true);
  return b;
}

/** Deterministic 16-byte filler so the layout preview is stable between renders. */
function nonceBytesForSlot(publicKey: Uint8Array): Uint8Array {
  return sha256(concatBytes(utf8('slot-nonce'), publicKey)).slice(0, 16);
}
