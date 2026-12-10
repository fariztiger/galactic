/**
 * Canonical signing messages.
 *
 * A flat, line-oriented, domain-separated text encoding, signed verbatim as
 * UTF-8. Text rather than a packed binary because a signature is worthless if
 * the signer cannot read what they are approving — the wallet shows these lines
 * to the user before anything is signed.
 *
 * The first line binds protocol version *and* instruction, so a registration
 * signature can never be replayed as a recovery signature.
 */

import { PROGRAM_ID, pqKeyHash } from './solana/wire.js';
import type { SchemeId } from './schemes/types.js';

export const DEFAULT_PROTOCOL_TAG = 'bobquantum/v1';

export interface RegistrationMessageParams {
  /** Protocol tag; the Lifeline app uses `lifeline/v1` for the same shape. */
  protocolTag?: string;
  cluster: string;
  programId?: string;
  authority: string;
  scheme: SchemeId;
  publicKey: Uint8Array;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

export function registerSlotMessage(params: RegistrationMessageParams): string {
  const tag = params.protocolTag ?? DEFAULT_PROTOCOL_TAG;
  return [
    `${tag}/register-slot`,
    `cluster=${params.cluster}`,
    `program=${params.programId ?? PROGRAM_ID}`,
    `authority=${params.authority}`,
    `scheme=${params.scheme}`,
    `pq_key=${pqKeyHash(params.publicKey)}`,
    `nonce=${params.nonce}`,
    `issued_at=${params.issuedAt}`,
    `expires_at=${params.expiresAt}`,
  ].join('\n');
}

export interface RecoveryMessageParams {
  protocolTag?: string;
  cluster: string;
  programId?: string;
  /** The account being recovered (its current authority). */
  authority: string;
  /** Where the authority moves to. */
  newAuthority: string;
  scheme: SchemeId;
  slotIndex: number;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  reason: string;
}

export function recoverAuthorityMessage(params: RecoveryMessageParams): string {
  const tag = params.protocolTag ?? DEFAULT_PROTOCOL_TAG;
  return [
    `${tag}/recover-authority`,
    `cluster=${params.cluster}`,
    `program=${params.programId ?? PROGRAM_ID}`,
    `authority=${params.authority}`,
    `new_authority=${params.newAuthority}`,
    `scheme=${params.scheme}`,
    `slot=${params.slotIndex}`,
    `nonce=${params.nonce}`,
    `issued_at=${params.issuedAt}`,
    `expires_at=${params.expiresAt}`,
    `reason=${params.reason}`,
  ].join('\n');
}

/** The first line of a message, e.g. `bobquantum/v1/register-slot`. */
export function messageKind(message: string): string {
  return message.split('\n', 1)[0] ?? '';
}

/** Read a single field out of a canonical message (for display and debugging). */
export function messageField(message: string, key: string): string | undefined {
  for (const line of message.split('\n')) {
    const index = line.indexOf('=');
    if (index === -1) continue;
    if (line.slice(0, index) === key) return line.slice(index + 1);
  }
  return undefined;
}
