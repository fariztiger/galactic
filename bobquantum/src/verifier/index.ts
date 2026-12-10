/**
 * Rule engine for recovery-key registration and recovery.
 *
 * Solana's recovery-key program does not exist yet (targeted Q1 2027), so the
 * useful thing a toolkit can ship today is the *rule set* it will have to
 * enforce — as executable code with a per-rule report, so that a wallet, a
 * program author and an auditor can all argue with the same artefact.
 *
 * Two modes, and the difference is the whole design:
 *
 *   guarded    Ed25519 still works. A recovery must be authorised by BOTH the
 *              classical authority and the registered PQ key. Stealing only the
 *              PQ secret cannot take the account.
 *   emergency  the network has withdrawn Ed25519. Only the PQ signature is
 *              accepted, because a signature under a withdrawn scheme is not
 *              evidence of anything. The rule is reported as `bypassed`, never
 *              silently dropped.
 */

import { ed25519 } from '@noble/curves/ed25519.js';
import { base58Decode, base58Encode, hexToBytes, isSolanaAddress, utf8 } from '../core/bytes.js';
import {
  messageKind,
  recoverAuthorityMessage,
  registerSlotMessage,
} from '../messages.js';
import { DEFAULT_DOMAIN } from '../schemes/types.js';
import type { SchemeId } from '../schemes/types.js';
import { createProvider } from '../schemes/index.js';
import { getScheme } from '../schemes/specs.js';
import { footprintFor } from '../solana/size.js';
import { PROGRAM_ID, pqKeyHash, type SignSchemeId, type SlotStatus } from '../solana/wire.js';

export type SchemeHealth = 'healthy' | 'deprecated' | 'broken';

export interface NetworkPolicy {
  cluster: string;
  health: Record<SignSchemeId, SchemeHealth>;
  /** Maximum accepted age of a signing intent, in seconds. */
  maxIntentAge: number;
}

export const DEFAULT_NETWORK: NetworkPolicy = {
  cluster: 'devnet',
  health: {
    ed25519: 'healthy',
    'falcon-512': 'healthy',
    'falcon-1024': 'healthy',
    'ml-dsa-44': 'healthy',
    'ml-dsa-65': 'healthy',
    'ml-dsa-87': 'healthy',
    'slh-dsa-sha2-128s': 'healthy',
    'slh-dsa-sha2-128f': 'healthy',
  },
  maxIntentAge: 900,
};

export const MAX_SLOTS = 4;

export interface Check {
  id: string;
  label: string;
  ok: boolean;
  severity: 'required' | 'advisory';
  detail: string;
  /** True when the rule was intentionally not applied. */
  bypassed?: boolean;
}

export interface VerificationReport {
  ok: boolean;
  mode: 'guarded' | 'emergency';
  checks: Check[];
  failed: string[];
  warnings: string[];
}

export class RuleError extends Error {
  readonly failed: string[];
  constructor(report: VerificationReport) {
    super(`verification failed: ${report.failed.join('; ')}`);
    this.name = 'RuleError';
    this.failed = report.failed;
  }
}

/** Throw a RuleError unless every required rule passed. */
export function requireValid(report: VerificationReport): VerificationReport {
  if (!report.ok) throw new RuleError(report);
  return report;
}

function finalize(checks: Check[], mode: 'guarded' | 'emergency'): VerificationReport {
  const failed = checks.filter((check) => check.severity === 'required' && !check.ok);
  return {
    ok: failed.length === 0,
    mode,
    checks,
    failed: failed.map((check) => check.label),
    warnings: checks.filter((check) => check.severity === 'advisory' && !check.ok).map((c) => c.label),
  };
}

function signatureOf(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (typeof value === 'string') {
    try {
      return hexToBytes(value);
    } catch {
      return null;
    }
  }
  return null;
}

function ed25519Valid(message: string, signature: Uint8Array | null, authority: string): boolean {
  if (!signature || !isSolanaAddress(authority)) return false;
  try {
    return ed25519.verify(signature, utf8(message), base58Decode(authority));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export interface RegistrationInput {
  network?: NetworkPolicy;
  /** Protocol tag the message was built with. Defaults to `bobquantum/v1`. */
  protocolTag?: string;
  /** Scheme domain tag; must match the one the keys signed under. */
  domain?: string;
  authority: string;
  scheme: SchemeId;
  publicKey: Uint8Array;
  /** Canonical message, exactly as signed. Re-derived and compared. */
  message: string;
  /** Ed25519 signature from the current authority. */
  authoritySignature?: Uint8Array | string;
  /** PQ signature (proof of possession) from the key being registered. */
  proofOfPossession: Uint8Array;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  /** Slots already registered on the account. */
  existingSlots: Array<{ scheme: SchemeId; status: SlotStatus }>;
  now?: number;
}

export function verifyRegistration(input: RegistrationInput): VerificationReport {
  const network = input.network ?? DEFAULT_NETWORK;
  const now = input.now ?? Math.floor(Date.now() / 1000);
  const checks: Check[] = [];
  const health = network.health[input.scheme];

  checks.push({
    id: 'domain',
    label: 'Domain separation',
    severity: 'required',
    ok:
      messageKind(input.message) === `${input.protocolTag ?? 'bobquantum/v1'}/register-slot`,
    detail:
      'The signature is bound to a protocol tag, the register instruction, this cluster and this program, so it cannot be replayed in another context.',
  });

  const expected = registerSlotMessage({
    protocolTag: input.protocolTag,
    cluster: network.cluster,
    programId: PROGRAM_ID,
    authority: input.authority,
    scheme: input.scheme,
    publicKey: input.publicKey,
    nonce: input.nonce,
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
  });
  checks.push({
    id: 'message-binding',
    label: 'Signed message matches the fields',
    severity: 'required',
    ok: expected === input.message,
    detail: `Re-derived from the instruction fields and compared byte for byte. It commits to sha256(pubkey) = ${pqKeyHash(input.publicKey)}.`,
  });

  checks.push({
    id: 'authority',
    label: 'Current authority signed',
    severity: 'required',
    ok: ed25519Valid(input.message, signatureOf(input.authoritySignature), input.authority),
    detail:
      'A valid Ed25519 signature from the account authority. Registration happens before any break, so a classical signature is the correct authorisation — and the reason post-break migration of unregistered accounts needs Ed25519-PoKoS instead.',
  });

  const pop = createProvider(input.scheme, input.domain ?? DEFAULT_DOMAIN).verify(
    input.proofOfPossession,
    utf8(input.message),
    input.publicKey,
  );
  checks.push({
    id: 'proof-of-possession',
    label: 'Proof of possession of the PQ key',
    severity: 'required',
    ok: pop,
    detail:
      'The registered key signed the message, so nobody can register a public key they do not hold and squat the slot.',
  });

  checks.push({
    id: 'scheme',
    label: 'Scheme accepted by the network',
    severity: 'required',
    ok: health !== 'broken',
    detail:
      health === 'broken'
        ? 'This scheme has been withdrawn; a registration under it would be dead on arrival.'
        : health === 'deprecated'
          ? 'Deprecated but still accepted. Registering it buys little, because it is on its way out.'
          : 'Scheme is in the network accepted-signature list.',
  });

  checks.push({
    id: 'freshness',
    label: 'Intent is fresh',
    severity: 'required',
    ok:
      input.issuedAt <= now + 60 &&
      now - input.issuedAt <= network.maxIntentAge &&
      input.expiresAt > now,
    detail: `Issued ${now - input.issuedAt}s ago; window ${network.maxIntentAge}s. A signed intent cannot be replayed months later.`,
  });

  const duplicate = input.existingSlots.some(
    (slot) => slot.scheme === input.scheme && slot.status === 'active',
  );
  checks.push({
    id: 'duplicate',
    label: 'No live slot for this scheme',
    severity: 'required',
    ok: !duplicate,
    detail: duplicate
      ? 'A slot for this scheme is already active; replacing it needs an explicit retire, so one compromised signature cannot evict a good backup key.'
      : 'Slot is free.',
  });

  checks.push({
    id: 'capacity',
    label: 'Slot capacity',
    severity: 'required',
    ok: input.existingSlots.length < MAX_SLOTS,
    detail: `${input.existingSlots.length}/${MAX_SLOTS} slots used.`,
  });

  return finalize(checks, network.health.ed25519 === 'broken' ? 'emergency' : 'guarded');
}

// ---------------------------------------------------------------------------
// Recovery
// ---------------------------------------------------------------------------

export interface RecoverySlot {
  scheme: SchemeId;
  status: SlotStatus;
  publicKey: Uint8Array;
}

export interface RecoveryInput {
  network?: NetworkPolicy;
  protocolTag?: string;
  domain?: string;
  /** Account being recovered: its current authority. */
  authority: string;
  /** Destination authority. */
  newAuthority: string;
  slot: RecoverySlot | undefined;
  slotIndex: number;
  message: string;
  pqSignature: Uint8Array;
  /** Required in guarded mode only. */
  authoritySignature?: Uint8Array | string;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  reason: string;
  /** Recovery nonces already spent on this account. */
  usedNonces?: string[];
  now?: number;
}

export function verifyRecovery(input: RecoveryInput): VerificationReport {
  const network = input.network ?? DEFAULT_NETWORK;
  const now = input.now ?? Math.floor(Date.now() / 1000);
  const emergency = network.health.ed25519 === 'broken';
  const checks: Check[] = [];
  const slot = input.slot;
  const health: SchemeHealth = slot ? network.health[slot.scheme] : 'broken';

  checks.push({
    id: 'domain',
    label: 'Domain separation',
    severity: 'required',
    ok: messageKind(input.message) === `${input.protocolTag ?? 'bobquantum/v1'}/recover-authority`,
    detail: 'Bound to the recover instruction, so a registration signature cannot be replayed as a recovery.',
  });

  const expected = slot
    ? recoverAuthorityMessage({
        protocolTag: input.protocolTag,
        cluster: network.cluster,
        programId: PROGRAM_ID,
        authority: input.authority,
        newAuthority: input.newAuthority,
        scheme: slot.scheme,
        slotIndex: input.slotIndex,
        nonce: input.nonce,
        issuedAt: input.issuedAt,
        expiresAt: input.expiresAt,
        reason: input.reason,
      })
    : '';
  checks.push({
    id: 'message-binding',
    label: 'Signed message matches the fields',
    severity: 'required',
    ok: Boolean(slot) && expected === input.message,
    detail:
      'Re-derived from the instruction fields, so a signature over one destination cannot be re-pointed at another by editing the transaction.',
  });

  checks.push({
    id: 'slot-active',
    label: 'Slot exists and is active',
    severity: 'required',
    ok: slot !== undefined && slot.status === 'active',
    detail:
      slot?.status === 'used'
        ? 'This slot was already consumed by an earlier recovery. One key, one rescue — otherwise a stolen PQ key is a permanent backdoor.'
        : slot?.status === 'retired'
          ? 'Slot was retired by the owner.'
          : 'Slot status is ACTIVE.',
  });

  checks.push({
    id: 'scheme',
    label: 'Scheme still accepted',
    severity: 'required',
    ok: health !== 'broken',
    detail:
      health === 'broken'
        ? 'This scheme is on the withdrawn list, so a recovery that depends on it is refused — exactly the case multi-scheme registration exists for.'
        : 'Scheme is accepted by the network.',
  });

  const pqOk = slot
    ? createProvider(slot.scheme, input.domain ?? DEFAULT_DOMAIN).verify(
        input.pqSignature,
        utf8(input.message),
        slot.publicKey,
      )
    : false;
  checks.push({
    id: 'pq-signature',
    label: 'PQ recovery signature',
    severity: 'required',
    ok: pqOk,
    detail: 'Verified against the public key committed in the account, not one supplied with the transaction.',
  });

  const replayed = (input.usedNonces ?? []).includes(input.nonce);
  checks.push({
    id: 'replay',
    label: 'Nonce unused',
    severity: 'required',
    ok: !replayed,
    detail: replayed
      ? 'This recovery nonce has already been spent. Without this rule a recovery transaction could be replayed indefinitely.'
      : 'Any fee payer may submit a recovery, so replay protection is load-bearing rather than decorative.',
  });

  checks.push({
    id: 'freshness',
    label: 'Intent is fresh',
    severity: 'required',
    ok: input.expiresAt > now && now - input.issuedAt <= network.maxIntentAge,
    detail: `Expires in ${Math.max(0, input.expiresAt - now)}s.`,
  });

  checks.push({
    id: 'destination',
    label: 'Destination is a valid distinct key',
    severity: 'required',
    ok: isSolanaAddress(input.newAuthority) && input.newAuthority !== input.authority,
    detail: 'A recovery that moves the authority to itself, or to a malformed key, would burn the account.',
  });

  if (emergency) {
    checks.push({
      id: 'guard',
      label: 'Classical signature requirement',
      severity: 'advisory',
      ok: true,
      bypassed: true,
      detail:
        'Skipped: Ed25519 is withdrawn. Requiring a signature under a broken scheme would make every account unrecoverable by construction.',
    });
  } else {
    checks.push({
      id: 'guard',
      label: 'Classical signature requirement',
      severity: 'required',
      ok: ed25519Valid(input.message, signatureOf(input.authoritySignature), input.authority),
      detail:
        'Guarded mode: while Ed25519 still works, recovery needs BOTH keys. Someone holding only the PQ secret cannot move the account.',
    });
  }

  return finalize(checks, emergency ? 'emergency' : 'guarded');
}

// ---------------------------------------------------------------------------
// Coverage
// ---------------------------------------------------------------------------

export interface CoverageSlot {
  scheme: SchemeId;
  status: SlotStatus;
}

export type CoverageGrade = 'unprotected' | 'fragile' | 'resilient';

export interface Coverage {
  activeSlots: number;
  totalSlots: number;
  pastSlots: number;
  /** Hardness assumptions still standing: `lattice`, `hash-based`. */
  liveAssumptions: string[];
  /** Live slots whose recovery instruction does not fit one transaction. */
  oversizeSlots: SchemeId[];
  score: 0 | 1 | 2 | 3;
  grade: CoverageGrade;
  headline: string;
  advice: string[];
}

/**
 * Score an account's recovery coverage.
 *
 * Two lattice schemes are *not* diversification: Falcon and ML-DSA fail
 * together. A second family is what turns a guess into a backup.
 */
export function coverageFor(slots: CoverageSlot[], network: NetworkPolicy = DEFAULT_NETWORK): Coverage {
  const live = slots.filter((slot) => slot.status === 'active' && network.health[slot.scheme] !== 'broken');
  const families = [...new Set(live.map((slot) => familyOfSlot(slot.scheme)))].sort();
  const lattice = families.includes('lattice');
  const hash = families.includes('hash-based');
  const oversizeSlots = live
    .map((slot) => slot.scheme)
    .filter(
      (scheme) =>
        footprintFor(scheme, 'recover').verdict === 'oversize' ||
        footprintFor(scheme, 'register').verdict === 'oversize',
    );

  let score: Coverage['score'] = 0;
  if (live.length >= 1) score = 1;
  if (live.length >= 2 && families.length >= 2) score = 2;
  if (live.length >= 3 && lattice && hash) score = 3;

  const advice: string[] = [];
  if (live.length === 0) {
    advice.push(
      'No live recovery key. If Ed25519 is withdrawn today this account cannot be proven, and there is no retroactive fix.',
    );
  }
  if (live.length > 0 && families.length === 1 && lattice) {
    advice.push(
      'Every live slot is lattice-based. Falcon and ML-DSA share one assumption — a lattice break takes both. Add an SLH-DSA slot for an independent one.',
    );
  }
  if (live.length === 1) {
    advice.push(
      'One slot is one point of failure: a late-breaking flaw in that single scheme strands the account.',
    );
  }
  if (oversizeSlots.length > 0) {
    advice.push(
      `${oversizeSlots.join(', ')} cannot fit in one transaction: the instruction exceeds the 4,096-byte v1 ceiling on register and/or recover, so this slot only counts once verification is chunked across transactions. Keep a scheme that fits alongside it.`,
    );
  }
  if (network.health.ed25519 !== 'healthy') {
    advice.push(
      network.health.ed25519 === 'broken'
        ? 'Ed25519 is withdrawn: recover with a surviving slot now, then re-register under the new authority.'
        : 'Ed25519 is deprecated: schedule the rotation before it is withdrawn.',
    );
  }

  const grade: CoverageGrade = score === 0 ? 'unprotected' : score === 1 ? 'fragile' : 'resilient';
  const headline =
    score === 0
      ? 'Unprotected'
      : score === 1
        ? 'Single point of failure'
        : score === 2
          ? 'Two independent assumptions'
          : 'Three-slot coverage';

  return {
    activeSlots: live.length,
    totalSlots: slots.length,
    pastSlots: slots.length - live.length,
    liveAssumptions: families,
    oversizeSlots,
    score,
    grade,
    headline,
    advice,
  };
}

function familyOfSlot(scheme: SchemeId): string {
  return getScheme(scheme).family;
}

/** Convenience: the base58 authority for a raw Ed25519 public key. */
export function authorityFromPublicKey(publicKey: Uint8Array): string {
  if (publicKey.length !== 32) throw new TypeError('an authority public key is 32 bytes');
  return base58Encode(publicKey);
}
