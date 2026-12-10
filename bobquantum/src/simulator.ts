/**
 * In-memory recovery program.
 *
 * Solana's native recovery-key program lands in Q1 2027. Until then the only way
 * to test a wallet's recovery flow end to end is to emulate the program — so
 * this simulator executes the same rule set the verifier reports on, keeps the
 * same account layout, and produces the same instruction bytes. A wallet
 * integration written against it should port to the real program without
 * changing anything above the submission call.
 *
 * It is deliberately *not* a chain: no fees, no confirmations, no rollback.
 * Rules are enforced in the order a program would enforce them, and a failed
 * rule throws a `RuleError` carrying the full report.
 */

import { base58Decode, bytesToHex, randomBytes, utf8 } from './core/bytes.js';
import { recoverAuthorityMessage, registerSlotMessage } from './messages.js';
import { createProvider } from './schemes/index.js';
import { DEFAULT_DOMAIN } from './schemes/types.js';
import type { SchemeId } from './schemes/types.js';
import {
  decodeAccount,
  encodeAccount,
  encodeRecoverInstruction,
  encodeRegisterInstruction,
  type AccountRecord,
  type AccountSlot,
} from './solana/wire.js';
import {
  DEFAULT_NETWORK,
  requireValid,
  verifyRecovery,
  verifyRegistration,
  type NetworkPolicy,
  type RecoverySlot,
  type VerificationReport,
} from './verifier/index.js';
import type { WalletDescriptor } from './readiness.js';

export const DEFAULT_INTENT_TTL = 900;

export interface SimulatorOptions {
  network?: NetworkPolicy;
  /** Defaults to `bobquantum/v1`; pass `lifeline/v1` to emulate the app. */
  protocolTag?: string;
  domain?: string;
  now?: () => number;
}

export interface RegisterRequest {
  authority: string;
  scheme: SchemeId;
  publicKey: Uint8Array;
  /** Ed25519 signature from the authority over the canonical message. */
  authoritySignature: Uint8Array;
  /** PQ signature from the key being registered (proof of possession). */
  proofOfPossession: Uint8Array;
  nonce?: string;
  issuedAt?: number;
  expiresAt?: number;
}

export interface RecoverRequest {
  authority: string;
  newAuthority: string;
  slotIndex: number;
  pqSignature: Uint8Array;
  /** Required while Ed25519 is healthy; ignored once it is withdrawn. */
  authoritySignature?: Uint8Array;
  nonce?: string;
  issuedAt?: number;
  expiresAt?: number;
  reason?: string;
}

export interface SimulatorResult {
  report: VerificationReport;
  account: AccountRecord;
  /** Instruction bytes, exactly as a program would receive them. */
  data: Uint8Array;
  message: string;
}

export class RecoverySimulator {
  readonly network: NetworkPolicy;
  readonly protocolTag: string;
  readonly domain: string;
  private readonly clock: () => number;
  private readonly accounts = new Map<string, AccountRecord>();
  private readonly spentNonces = new Map<string, Set<string>>();

  constructor(options: SimulatorOptions = {}) {
    this.network = options.network ?? DEFAULT_NETWORK;
    this.protocolTag = options.protocolTag ?? 'bobquantum/v1';
    this.domain = options.domain ?? DEFAULT_DOMAIN;
    this.clock = options.now ?? (() => Math.floor(Date.now() / 1000));
  }

  now(): number {
    return this.clock();
  }

  /** Nonce in the wire format: 16 random bytes as lowercase hex. */
  nonce(): string {
    return bytesToHex(randomBytes(16));
  }

  account(authority: string): AccountRecord | undefined {
    return this.accounts.get(authority);
  }

  /** The account's on-chain bytes, so a test can decode what was written. */
  accountBytes(authority: string): Uint8Array | undefined {
    const record = this.accounts.get(authority);
    return record ? encodeAccount(record) : undefined;
  }

  register(request: RegisterRequest): SimulatorResult {
    const now = this.now();
    const nonce = request.nonce ?? this.nonce();
    const issuedAt = request.issuedAt ?? now;
    const expiresAt = request.expiresAt ?? now + DEFAULT_INTENT_TTL;
    const authority = request.authority;

    const record: AccountRecord = this.accounts.get(authority) ?? {
      version: 1,
      bump: 255,
      rotated: false,
      authority: new Uint8Array(32),
      slots: [],
    };

    const message = registerSlotMessage({
      protocolTag: this.protocolTag,
      cluster: this.network.cluster,
      authority,
      scheme: request.scheme,
      publicKey: request.publicKey,
      nonce,
      issuedAt,
      expiresAt,
    });

    const report = verifyRegistration({
      network: this.network,
      protocolTag: this.protocolTag,
      domain: this.domain,
      authority,
      scheme: request.scheme,
      publicKey: request.publicKey,
      message,
      authoritySignature: request.authoritySignature,
      proofOfPossession: request.proofOfPossession,
      nonce,
      issuedAt,
      expiresAt,
      existingSlots: record.slots.map((slot) => ({ scheme: slot.scheme, status: slot.status })),
      now,
    });
    requireValid(report);

    const slot: AccountSlot = {
      scheme: request.scheme,
      status: 'active',
      publicKey: request.publicKey,
      nonce,
      registeredAt: issuedAt,
      lastUsedAt: 0,
    };
    const next: AccountRecord = { ...record, slots: [...record.slots, slot] };
    this.accounts.set(authority, next);

    const data = encodeRegisterInstruction({
      scheme: request.scheme,
      publicKey: request.publicKey,
      signature: request.proofOfPossession,
      nonce,
      issuedAt,
      expiresAt,
    });

    // Round-trip through the account codec: if the bytes cannot be read back,
    // the simulator should not pretend the write succeeded.
    return { report, account: decodeAccount(encodeAccount(next)), data, message };
  }

  recover(request: RecoverRequest): SimulatorResult {
    const now = this.now();
    const nonce = request.nonce ?? this.nonce();
    const issuedAt = request.issuedAt ?? now;
    const expiresAt = request.expiresAt ?? now + DEFAULT_INTENT_TTL;
    const reason = request.reason ?? 'Key rotation';
    const record = this.accounts.get(request.authority);
    if (!record) throw new Error(`no recovery account at ${request.authority}`);
    const slot = record.slots[request.slotIndex];
    if (!slot) throw new Error(`no slot ${request.slotIndex} on ${request.authority}`);

    const message = recoverAuthorityMessage({
      protocolTag: this.protocolTag,
      cluster: this.network.cluster,
      authority: request.authority,
      newAuthority: request.newAuthority,
      scheme: slot.scheme,
      slotIndex: request.slotIndex,
      nonce,
      issuedAt,
      expiresAt,
      reason,
    });

    const recoverySlot: RecoverySlot = {
      scheme: slot.scheme,
      status: slot.status,
      publicKey: slot.publicKey,
    };

    const report = verifyRecovery({
      network: this.network,
      protocolTag: this.protocolTag,
      domain: this.domain,
      authority: request.authority,
      newAuthority: request.newAuthority,
      slot: recoverySlot,
      slotIndex: request.slotIndex,
      message,
      pqSignature: request.pqSignature,
      authoritySignature: request.authoritySignature,
      nonce,
      issuedAt,
      expiresAt,
      reason,
      usedNonces: [...(this.spentNonces.get(request.authority) ?? [])],
      now,
    });
    requireValid(report);

    const slots = record.slots.map((entry, index) =>
      index === request.slotIndex
        ? { ...entry, status: 'used' as const, lastUsedAt: issuedAt }
        : entry,
    );
    const authorityBytes = base58Decode(request.newAuthority);
    const next: AccountRecord = {
      ...record,
      rotated: true,
      authority: authorityBytes,
      slots,
    };
    this.accounts.delete(request.authority);
    this.accounts.set(request.newAuthority, next);

    const spent = this.spentNonces.get(request.authority) ?? new Set<string>();
    spent.add(nonce);
    this.spentNonces.set(request.newAuthority, spent);

    const data = encodeRecoverInstruction({
      scheme: slot.scheme,
      slotIndex: request.slotIndex,
      signature: request.pqSignature,
      nonce,
      issuedAt,
      expiresAt,
      newAuthority: authorityBytes,
    });

    return { report, account: decodeAccount(encodeAccount(next)), data, message };
  }

  /** Register and immediately prove possession — the two-call happy path. */
  keypair(scheme: SchemeId) {
    const provider = createProvider(scheme, this.domain);
    const keys = provider.keygen();
    return {
      ...keys,
      sign: (message: string) => provider.sign(utf8(message), keys.secretKey),
      verify: (signature: Uint8Array, message: string) =>
        provider.verify(signature, utf8(message), keys.publicKey),
    };
  }

  /** Every account as a scanner input. */
  fleet(): WalletDescriptor[] {
    return [...this.accounts.entries()].map(([address, record]) => ({
      address,
      name: address,
      slots: record.slots.map((slot) => ({
        scheme: slot.scheme as SchemeId,
        status: slot.status,
      })),
    }));
  }
}

