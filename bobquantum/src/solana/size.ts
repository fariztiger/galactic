/**
 * Transaction-size budgeting.
 *
 * The two numbers that decide whether a post-quantum scheme is usable on Solana
 * today:
 *
 *   1,232 B  legacy transaction ceiling
 *   4,096 B  transaction v1 ceiling (live since September 2026)
 *
 * A PQ signature travels in instruction data, so the fee payer's 64-byte
 * Ed25519 signature is the only signature the transaction itself carries. That
 * is what lets any sponsor or relayer submit a recovery.
 */

import { getScheme } from '../schemes/specs.js';
import type { SchemeId } from '../schemes/types.js';
import { LEGACY_TX_LIMIT, V1_TX_LIMIT } from './wire.js';

/**
 * Fixed transaction overhead: 1 sig-count byte, 64-byte fee-payer signature,
 * 3-byte message header, 3 account keys, 32-byte blockhash, 1 instruction, and
 * the program/account index bytes.
 */
export const TRANSACTION_OVERHEAD = 201;

/** Solana compact-u16 (shortvec) length prefix. */
export function compactU16Length(value: number): number {
  if (value < 0x80) return 1;
  if (value < 0x4000) return 2;
  return 3;
}

export function transactionSize(instructionDataBytes: number): number {
  return TRANSACTION_OVERHEAD + compactU16Length(instructionDataBytes) + instructionDataBytes;
}

export type FootprintVerdict = 'legacy' | 'v1-only' | 'oversize';

export interface Footprint {
  instructionData: number;
  transaction: number;
  verdict: FootprintVerdict;
  /** Bytes left under the applicable ceiling; negative when it does not fit. */
  headroom: number;
  /** Bytes over the transaction-v1 ceiling, 0 when it fits. */
  overflow: number;
  /** Transactions needed if the payload is chunked under v1. */
  chunks: number;
}

export function transactionFootprint(instructionDataBytes: number): Footprint {
  if (!Number.isInteger(instructionDataBytes) || instructionDataBytes < 0) {
    throw new TypeError('instructionDataBytes must be a non-negative integer');
  }
  const transaction = transactionSize(instructionDataBytes);
  const verdict: FootprintVerdict =
    transaction <= LEGACY_TX_LIMIT ? 'legacy' : transaction <= V1_TX_LIMIT ? 'v1-only' : 'oversize';
  const ceiling = verdict === 'legacy' ? LEGACY_TX_LIMIT : V1_TX_LIMIT;
  const usablePerChunk = V1_TX_LIMIT - TRANSACTION_OVERHEAD - 2;
  return {
    instructionData: instructionDataBytes,
    transaction,
    verdict,
    headroom: ceiling - transaction,
    overflow: Math.max(0, transaction - V1_TX_LIMIT),
    chunks: verdict === 'oversize' ? Math.ceil(instructionDataBytes / usablePerChunk) : 1,
  };
}

/** Instruction data size: `39 + publicKey + signature` for registration. */
export function registerInstructionSize(scheme: SchemeId): number {
  const spec = getScheme(scheme);
  return 39 + spec.publicKeyLen + spec.signatureLen;
}

/** Instruction data size: `70 + signature` for recovery. */
export function recoverInstructionSize(scheme: SchemeId): number {
  return 70 + getScheme(scheme).signatureLen;
}

export function footprintFor(scheme: SchemeId, kind: 'register' | 'recover'): Footprint {
  return transactionFootprint(
    kind === 'register' ? registerInstructionSize(scheme) : recoverInstructionSize(scheme),
  );
}

/** Human-readable one-liner, for CLIs and logs. */
export function describeFootprint(footprint: Footprint): string {
  if (footprint.verdict === 'legacy') {
    return `fits a legacy transaction with ${footprint.headroom} B to spare`;
  }
  if (footprint.verdict === 'v1-only') {
    return `requires transaction v1, ${footprint.headroom} B to spare`;
  }
  return `${footprint.overflow} B over the v1 ceiling — needs ${footprint.chunks} transactions`;
}

export const TX_LIMITS = { legacy: LEGACY_TX_LIMIT, v1: V1_TX_LIMIT } as const;
