/**
 * Recovery-key wire format.
 *
 * Solana's plan is for accounts to pre-register post-quantum keys so the
 * network can move to a key the holder still controls when a scheme is
 * withdrawn. This module is the client half of that: the exact bytes a program
 * would receive, the exact account layout it would write, and the encoders and
 * decoders for both.
 *
 * Everything is fixed-offset and little-endian so a reviewer can check it by
 * hand and a program author can re-implement it without guessing.
 */

import { sha256 } from '@noble/hashes/sha2.js';
import { base58Decode, base58Encode, concatBytes, hexToBytes, utf8 } from '../core/bytes.js';
import type { SchemeId } from '../schemes/types.js';

export type SignSchemeId = SchemeId | 'ed25519';

export const PROTOCOL_VERSION = 1;

/** Instruction discriminators. Permanent: never renumber. */
export const IX = {
  RegisterSlot: 0,
  RecoverAuthority: 1,
} as const;

/**
 * Stable scheme codes. 0–3 match the three schemes named in Solana's plan, so
 * accounts written by the Lifeline reference app decode here unchanged.
 */
export const SCHEME_CODES: Record<SignSchemeId, number> = {
  ed25519: 0,
  'falcon-512': 1,
  'ml-dsa-44': 2,
  'slh-dsa-sha2-128s': 3,
  'falcon-1024': 4,
  'ml-dsa-65': 5,
  'ml-dsa-87': 6,
  'slh-dsa-sha2-128f': 7,
};

export const CODE_TO_SCHEME: Record<number, SignSchemeId> = Object.fromEntries(
  Object.entries(SCHEME_CODES).map(([id, code]) => [code, id as SignSchemeId]),
);

export type SlotStatus = 'active' | 'used' | 'retired';
export const SLOT_STATUS_CODES: Record<SlotStatus, number> = { active: 0, used: 1, retired: 2 };
export const CODE_TO_SLOT_STATUS: Record<number, SlotStatus> = { 0: 'active', 1: 'used', 2: 'retired' };

/** 1,232 B is the legacy transaction ceiling; 4,096 B is transaction v1. */
export const LEGACY_TX_LIMIT = 1232;
export const V1_TX_LIMIT = 4096;

/** Lamports per byte-year × 2 years, the rent-exemption constant. */
export const RENT_LAMPORTS_PER_BYTE_2Y = 6960;

/**
 * Placeholder program id: base58(sha256("bobquantum.recovery.program.v1")).
 * Deterministic so receipts stay comparable; replace with the deployed address.
 */
export const PROGRAM_ID = base58Encode(sha256(utf8('bobquantum.recovery.program.v1')));

export function programIdBytes(): Uint8Array {
  return base58Decode(PROGRAM_ID);
}

/** Commitment to a public key: base58(sha256(pubkey)). */
export function pqKeyHash(publicKey: Uint8Array): string {
  if (!(publicKey instanceof Uint8Array) || publicKey.length === 0) {
    throw new TypeError('publicKey must be a non-empty Uint8Array');
  }
  return base58Encode(sha256(publicKey));
}

// ---------------------------------------------------------------------------
// Writer / Reader
// ---------------------------------------------------------------------------

class Writer {
  private parts: Uint8Array[] = [];
  u8(value: number): this {
    this.parts.push(new Uint8Array([value & 0xff]));
    return this;
  }
  u16(value: number): this {
    const bytes = new Uint8Array(2);
    new DataView(bytes.buffer).setUint16(0, value, true);
    this.parts.push(bytes);
    return this;
  }
  i64(value: number): this {
    if (!Number.isSafeInteger(value)) throw new TypeError('i64 field must be a safe integer');
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setBigInt64(0, BigInt(value), true);
    this.parts.push(bytes);
    return this;
  }
  bytesWithLength(value: Uint8Array): this {
    if (value.length > 0xffff) throw new TypeError('field too large for a u16 length prefix');
    this.u16(value.length);
    this.parts.push(value);
    return this;
  }
  raw(value: Uint8Array): this {
    this.parts.push(value);
    return this;
  }
  finish(): Uint8Array {
    return concatBytes(...this.parts);
  }
}

class Reader {
  private offset = 0;
  private readonly view: DataView;
  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get remaining(): number {
    return this.bytes.length - this.offset;
  }
  u8(): number {
    this.need(1);
    return this.bytes[this.offset++]!;
  }
  u16(): number {
    this.need(2);
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }
  i64(): number {
    this.need(8);
    const value = this.view.getBigInt64(this.offset, true);
    this.offset += 8;
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new TypeError('i64 field exceeds safe range');
    return Number(value);
  }
  take(length: number): Uint8Array {
    this.need(length);
    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }
  private need(length: number): void {
    if (this.offset + length > this.bytes.length) {
      throw new TypeError('truncated instruction data');
    }
  }
}

function nonceBytes(nonce: string): Uint8Array {
  if (typeof nonce !== 'string' || !/^[0-9a-fA-F]{32}$/.test(nonce)) {
    throw new TypeError('nonce must be 16 bytes of hex');
  }
  return hexToBytes(nonce);
}

// ---------------------------------------------------------------------------
// RegisterSlot
// ---------------------------------------------------------------------------

export interface RegisterInstruction {
  scheme: SchemeId;
  publicKey: Uint8Array;
  /** Proof of possession over the canonical registration message. */
  signature: Uint8Array;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

/**
 * `39 + pk + sig` bytes:
 *   u8 version | u8 ix=0 | u8 scheme | u16 pkLen | pk | u16 sigLen | sig |
 *   16 nonce | i64 issuedAt | i64 expiresAt
 */
export function encodeRegisterInstruction(instruction: RegisterInstruction): Uint8Array {
  const code = SCHEME_CODES[instruction.scheme];
  // Code 0 is Ed25519: never a valid recovery scheme, even from untyped JS.
  if (code === undefined || code === 0) {
    throw new TypeError(`not a post-quantum scheme: ${String(instruction.scheme)}`);
  }
  return new Writer()
    .u8(PROTOCOL_VERSION)
    .u8(IX.RegisterSlot)
    .u8(code)
    .bytesWithLength(instruction.publicKey)
    .bytesWithLength(instruction.signature)
    .raw(nonceBytes(instruction.nonce))
    .i64(instruction.issuedAt)
    .i64(instruction.expiresAt)
    .finish();
}

export function decodeRegisterInstruction(bytes: Uint8Array): RegisterInstruction {
  const reader = new Reader(bytes);
  if (reader.u8() !== PROTOCOL_VERSION) throw new TypeError('unsupported protocol version');
  if (reader.u8() !== IX.RegisterSlot) throw new TypeError('not a RegisterSlot instruction');
  const scheme = CODE_TO_SCHEME[reader.u8()];
  if (!scheme || scheme === 'ed25519') throw new TypeError('instruction names a non-PQ scheme');
  const publicKey = reader.take(reader.u16());
  const signature = reader.take(reader.u16());
  const nonce = bytesToHexLocal(reader.take(16));
  const issuedAt = reader.i64();
  const expiresAt = reader.i64();
  if (reader.remaining !== 0) throw new TypeError('trailing bytes after RegisterSlot');
  return { scheme, publicKey, signature, nonce, issuedAt, expiresAt };
}

// ---------------------------------------------------------------------------
// RecoverAuthority
// ---------------------------------------------------------------------------

export interface RecoverInstruction {
  scheme: SchemeId;
  slotIndex: number;
  signature: Uint8Array;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  newAuthority: Uint8Array;
}

/**
 * `70 + sig` bytes:
 *   u8 version | u8 ix=1 | u8 scheme | u8 slotIndex | u16 sigLen | sig |
 *   16 nonce | i64 issuedAt | i64 expiresAt | 32 newAuthority
 *
 * Note what is absent: the public key. Recovery verifies against the key
 * already committed in the account, never one supplied with the transaction.
 */
export function encodeRecoverInstruction(instruction: RecoverInstruction): Uint8Array {
  const code = SCHEME_CODES[instruction.scheme];
  // Code 0 is Ed25519: never a valid recovery scheme, even from untyped JS.
  if (code === undefined || code === 0) {
    throw new TypeError(`not a post-quantum scheme: ${String(instruction.scheme)}`);
  }
  if (instruction.newAuthority.length !== 32) {
    throw new TypeError('newAuthority must be 32 bytes');
  }
  if (!Number.isInteger(instruction.slotIndex) || instruction.slotIndex < 0 || instruction.slotIndex > 255) {
    throw new TypeError('slotIndex must be an integer 0-255');
  }
  return new Writer()
    .u8(PROTOCOL_VERSION)
    .u8(IX.RecoverAuthority)
    .u8(code)
    .u8(instruction.slotIndex)
    .bytesWithLength(instruction.signature)
    .raw(nonceBytes(instruction.nonce))
    .i64(instruction.issuedAt)
    .i64(instruction.expiresAt)
    .raw(instruction.newAuthority)
    .finish();
}

export function decodeRecoverInstruction(bytes: Uint8Array): RecoverInstruction {
  const reader = new Reader(bytes);
  if (reader.u8() !== PROTOCOL_VERSION) throw new TypeError('unsupported protocol version');
  if (reader.u8() !== IX.RecoverAuthority) throw new TypeError('not a RecoverAuthority instruction');
  const scheme = CODE_TO_SCHEME[reader.u8()];
  if (!scheme || scheme === 'ed25519') throw new TypeError('instruction names a non-PQ scheme');
  const slotIndex = reader.u8();
  const signature = reader.take(reader.u16());
  const nonce = bytesToHexLocal(reader.take(16));
  const issuedAt = reader.i64();
  const expiresAt = reader.i64();
  const newAuthority = reader.take(32);
  if (reader.remaining !== 0) throw new TypeError('trailing bytes after RecoverAuthority');
  return { scheme, slotIndex, signature, nonce, issuedAt, expiresAt, newAuthority };
}

function bytesToHexLocal(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

// ---------------------------------------------------------------------------
// Registry account layout
// ---------------------------------------------------------------------------
//  0     u8    version
//  1     u8    bump
//  2     u8    slotCount
//  3     u8    flags (bit0: authority rotated by a recovery)
//  4..36 [32]  authority — the Ed25519 key the account was opened with
//  36..  slots
//
// slot:
//  u8 scheme | u8 status | u16 pkLen | pk | [32] sha256(pk) | [16] nonce |
//  i64 registeredAt | i64 expiresAt (always 0) | i64 lastUsedAt

export const ACCOUNT_HEADER_LEN = 36;

export function slotSize(publicKeyLen: number): number {
  return 1 + 1 + 2 + publicKeyLen + 32 + 16 + 8 + 8 + 8;
}

export function accountSize(publicKeyLens: number[]): number {
  return ACCOUNT_HEADER_LEN + publicKeyLens.reduce((sum, len) => sum + slotSize(len), 0);
}

export function rentExemptLamports(dataSize: number): number {
  return (dataSize + 128) * RENT_LAMPORTS_PER_BYTE_2Y;
}

export interface AccountSlot {
  /** Recovery slots are always post-quantum; the authority is the Ed25519 key. */
  scheme: SchemeId;
  status: SlotStatus;
  publicKey: Uint8Array;
  nonce: string;
  registeredAt: number;
  lastUsedAt: number;
}

export interface AccountRecord {
  version: number;
  bump: number;
  rotated: boolean;
  authority: Uint8Array;
  slots: AccountSlot[];
}

export function encodeAccount(record: AccountRecord): Uint8Array {
  if (record.authority.length !== 32) throw new TypeError('authority must be 32 bytes');
  const slots = record.slots.map((slot) => {
    const code = SCHEME_CODES[slot.scheme];
    if (code === undefined || code === 0) {
      throw new TypeError(`not a post-quantum slot scheme: ${String(slot.scheme)}`);
    }
    return concatBytes(
      new Uint8Array([code, SLOT_STATUS_CODES[slot.status]]),
      u16Bytes(slot.publicKey.length),
      slot.publicKey,
      sha256(slot.publicKey),
      nonceBytes(slot.nonce),
      i64Bytes(slot.registeredAt),
      // Recovery slots never expire; the field is reserved and always zero.
      i64Bytes(0),
      i64Bytes(slot.lastUsedAt),
    );
  });
  return concatBytes(
    new Uint8Array([record.version ?? PROTOCOL_VERSION, record.bump & 0xff, slots.length, record.rotated ? 1 : 0]),
    record.authority,
    ...slots,
  );
}

export function decodeAccount(bytes: Uint8Array): AccountRecord {
  const reader = new Reader(bytes);
  const version = reader.u8();
  if (version !== PROTOCOL_VERSION) throw new TypeError(`unsupported account version: ${version}`);
  const bump = reader.u8();
  const slotCount = reader.u8();
  const flags = reader.u8();
  const authority = reader.take(32);
  const slots: AccountSlot[] = [];
  for (let i = 0; i < slotCount; i++) {
    const code = reader.u8();
    const decoded = CODE_TO_SCHEME[code];
    if (!decoded || decoded === 'ed25519') throw new TypeError(`unknown scheme code: ${code}`);
    const scheme = decoded;
    const statusCode = reader.u8();
    const status = CODE_TO_SLOT_STATUS[statusCode];
    if (!status) throw new TypeError(`unknown slot status: ${statusCode}`);
    const publicKey = reader.take(reader.u16());
    const commitment = reader.take(32);
    const expected = sha256(publicKey);
    for (let b = 0; b < 32; b++) {
      if (commitment[b] !== expected[b]) {
        throw new TypeError('slot key commitment does not match the public key');
      }
    }
    const nonce = bytesToHexLocal(reader.take(16));
    const registeredAt = reader.i64();
    reader.i64(); // reserved
    const lastUsedAt = reader.i64();
    slots.push({ scheme, status, publicKey, nonce, registeredAt, lastUsedAt });
  }
  if (reader.remaining !== 0) throw new TypeError('trailing bytes after account data');
  return { version, bump, rotated: (flags & 1) === 1, authority, slots };
}

function u16Bytes(value: number): Uint8Array {
  const bytes = new Uint8Array(2);
  new DataView(bytes.buffer).setUint16(0, value, true);
  return bytes;
}

function i64Bytes(value: number): Uint8Array {
  if (!Number.isSafeInteger(value)) throw new TypeError('timestamp must be a safe integer');
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigInt64(0, BigInt(value), true);
  return bytes;
}
