/**
 * The verifier.
 *
 * A native program cannot be deployed for this hackathon (and the real one is
 * not scheduled until Q1 2027), so Lifeline ships the rule set it will have to
 * implement — as executable code, with a report for every individual check.
 * The UI never says "valid"; it says which rule passed and why, so the
 * cryptography is inspectable instead of asserted.
 *
 * Two verification modes exist, and the difference is the whole idea:
 *
 *   guarded    - Ed25519 still works. A recovery must be authorised by BOTH the
 *                classical authority and the registered PQ key. Stealing the
 *                PQ secret alone cannot take the account.
 *   emergency  - the network has withdrawn Ed25519. Only the PQ signature is
 *                accepted, because the classical signature is no longer
 *                meaningful. The PQ signature becomes the sole proof.
 *
 * The transition between the two is the "curve break drill".
 */

import { base58Decode, base58Encode } from './bytes';
import {
  PROGRAM_ID,
  pqKeyHash,
  recoverMessage,
  registerMessage,
  slotSize,
  ACCOUNT_HEADER_LEN,
  type SlotStatus,
} from './protocol';
import {
  SCHEMES,
  type PqSchemeId,
  type SchemeHealth,
  type SignSchemeId,
  assumptionFamilies,
  pqVerify,
} from './schemes';
import { ed25519Verify, isValidAddress } from './wallet';

export type NetworkHealth = Record<SignSchemeId, SchemeHealth>;

export interface Network {
  cluster: string;
  health: NetworkHealth;
  /** Maximum accepted age of a signing intent, in seconds. */
  maxIntentAge: number;
}

export const DEFAULT_NETWORK: Network = {
  cluster: 'devnet',
  health: {
    ed25519: 'healthy',
    'falcon-512': 'healthy',
    'ml-dsa-44': 'healthy',
    'slh-dsa-128s': 'healthy',
  },
  maxIntentAge: 900,
};

export const MAX_SLOTS = 4;

export interface Check {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
  /** `required` failures reject; `advisory` failures only warn. */
  severity: 'required' | 'advisory';
  /** True when a rule was intentionally not applied (e.g. Ed25519 withdrawn). */
  bypassed?: boolean;
}

export interface VerificationReport {
  ok: boolean;
  mode: 'guarded' | 'emergency';
  checks: Check[];
  failed: string[];
  warnings: string[];
}

export type SlotRecord = {
  scheme: PqSchemeId;
  status: SlotStatus;
  publicKeyB58: string;
  keyHash: string;
  nonce: string;
  registeredAt: number;
  lastUsedAt: number;
};

export interface RegistrationInput {
  network: Network;
  authority: string;
  /** Canonical message, exactly as signed. */
  message: string;
  scheme: PqSchemeId;
  publicKey: Uint8Array;
  ed25519Signature: Uint8Array;
  pqSignature: Uint8Array;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  existingSlots: SlotRecord[];
  now: number;
}

export function verifyRegistration(input: RegistrationInput): VerificationReport {
  const checks: Check[] = [];
  const health = input.network.health[input.scheme];
  const expectedHash = pqKeyHash(input.publicKey);

  checks.push({
    id: 'domain',
    label: 'Domain separation',
    severity: 'required',
    ok:
      input.message.startsWith('lifeline/v1/register-slot\n') &&
      input.message.includes(`program=${PROGRAM_ID}`) &&
      input.message.includes(`cluster=${input.network.cluster}`),
    detail:
      'The signature is bound to protocol v1, the register instruction, this cluster and this program id. A signature produced for one context cannot be replayed in another.',
  });

  let authorityOk = false;
  try {
    const authorityKey = base58Decode(input.authority);
    authorityOk = ed25519Verify(
      input.ed25519Signature,
      input.message,
      authorityKey,
    );
  } catch {
    authorityOk = false;
  }
  checks.push({
    id: 'authority',
    label: 'Current authority signed',
    severity: 'required',
    ok: authorityOk,
    detail:
      'A valid Ed25519 signature from the account authority. Registration happens before any break, so a classical signature is the correct authorisation here.',
  });

  checks.push({
    id: 'scheme',
    label: 'Scheme accepted by network',
    severity: 'required',
    ok: health !== 'broken',
    detail:
      health === 'broken'
        ? 'The network has withdrawn this scheme; new registrations under it would be dead on arrival.'
        : health === 'deprecated'
          ? 'Scheme is deprecated but still accepted today. Registering it is allowed — it buys little, because it is already on its way out.'
          : 'Scheme is in the network accepted-signature list.',
  });

  const pop = pqVerify(
    input.scheme,
    input.pqSignature,
    new TextEncoder().encode(input.message),
    input.publicKey,
  );
  checks.push({
    id: 'pop',
    label: 'Proof of possession of PQ key',
    severity: 'required',
    ok: pop.valid,
    detail: `${SCHEMES[input.scheme].name} signature verified in ${pop.ms.toFixed(2)} ms. Without this, anyone could register someone else's public key and squat the slot${
      pop.error ? ` (${pop.error})` : ''
    }.`,
  });

  // Recompute the canonical message from the fields instead of trusting the
  // copy the caller handed us. Without this, a verifier can be fed a valid
  // signature over message A alongside field values describing key B.
  const expectedMessage = registerMessage({
    authority: input.authority,
    scheme: input.scheme,
    publicKey: input.publicKey,
    nonce: input.nonce,
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
    cluster: input.network.cluster,
  });
  checks.push({
    id: 'message-binding',
    label: 'Signed message matches the fields',
    severity: 'required',
    ok: expectedMessage === input.message,
    detail: `Message re-derived from the instruction fields and compared byte for byte. It commits to sha256(pubkey) = ${expectedHash}, so a signature over a different key cannot be lifted into this registration.`,
  });

  const age = input.now - input.issuedAt;
  const fresh =
    input.issuedAt <= input.now + 60 &&
    age <= input.network.maxIntentAge &&
    input.expiresAt > input.now;
  checks.push({
    id: 'freshness',
    label: 'Intent is fresh',
    severity: 'required',
    ok: fresh,
    detail: `Issued ${age}s ago, expires in ${Math.max(0, input.expiresAt - input.now)}s, window ${input.network.maxIntentAge}s. Stale authorisations cannot be replayed months later.`,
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
      ? 'A slot for this scheme is already active. Replacing it needs an explicit retire, so a single compromised signature cannot evict a good backup key.'
      : 'Slot is free.',
  });

  checks.push({
    id: 'capacity',
    label: 'Slot capacity',
    severity: 'required',
    ok: input.existingSlots.length < MAX_SLOTS,
    detail: `${input.existingSlots.length}/${MAX_SLOTS} slots used. The account is rent-exempt at ${ACCOUNT_HEADER_LEN}+ bytes; capacity is capped so account size stays predictable.`,
  });

  const failed = checks.filter((c) => c.severity === 'required' && !c.ok);
  return {
    ok: failed.length === 0,
    mode: input.network.health.ed25519 === 'broken' ? 'emergency' : 'guarded',
    checks,
    failed: failed.map((c) => c.label),
    warnings: checks.filter((c) => !c.ok && c.severity === 'advisory').map((c) => c.label),
  };
}

export interface RecoveryInput {
  network: Network;
  /** Account being recovered. */
  authority: string;
  /** Where the authority moves to. */
  newAuthority: string;
  slot: SlotRecord;
  slotIndex: number;
  message: string;
  pqSignature: Uint8Array;
  /** Needed in guarded mode only. */
  ed25519Signature?: Uint8Array;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  /** Free-text reason, part of the signed message. */
  reason: string;
  usedNonces: string[];
  now: number;
}

export function verifyRecovery(input: RecoveryInput): VerificationReport {
  const checks: Check[] = [];
  const health: SchemeHealth = input.network.health[input.slot.scheme];
  const emergency = input.network.health.ed25519 === 'broken';

  checks.push({
    id: 'domain',
    label: 'Domain separation',
    severity: 'required',
    ok:
      input.message.startsWith('lifeline/v1/recover-authority\n') &&
      input.message.includes(`program=${PROGRAM_ID}`),
    detail:
      'Bound to protocol v1 and the recover instruction, so a registration signature cannot be replayed as a recovery.',
  });

  const expectedMessage = recoverMessage({
    authority: input.authority,
    newAuthority: input.newAuthority,
    scheme: input.slot.scheme,
    slotIndex: input.slotIndex,
    nonce: input.nonce,
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
    reason: input.reason,
  });
  checks.push({
    id: 'message-binding',
    label: 'Signed message matches the fields',
    severity: 'required',
    ok: expectedMessage === input.message,
    detail:
      'Re-derived from the instruction fields. A signature over one destination authority cannot be re-pointed at another by editing the transaction.',
  });

  checks.push({
    id: 'account',
    label: 'Registered account exists',
    severity: 'required',
    ok: input.slot !== undefined && input.slot !== null,
    detail: 'Recovery is only possible against a slot committed before the break.',
  });

  checks.push({
    id: 'slot',
    label: 'Slot is active',
    severity: 'required',
    ok: input.slot?.status === 'active',
    detail:
      input.slot?.status === 'used'
        ? 'This slot was already consumed by an earlier recovery. One key, one rescue — otherwise a stolen PQ key is a permanent backdoor.'
        : input.slot?.status === 'retired'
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
        ? "This scheme is on the network's withdrawn list. Recoveries that depend on it are refused — exactly the scenario multi-slot registration exists for."
        : health === 'deprecated'
          ? 'Scheme is deprecated but still accepted. Recovery works; rotate to a fresh scheme afterwards.'
          : 'Scheme is accepted.',
  });

  const pop = pqVerify(
    input.slot.scheme,
    input.pqSignature,
    new TextEncoder().encode(input.message),
    base58Decode(input.slot.publicKeyB58),
  );
  checks.push({
    id: 'pq-signature',
    label: `${SCHEMES[input.slot.scheme].name} recovery signature`,
    severity: 'required',
    ok: pop.valid,
    detail: `Verified against the public key committed on chain, not one supplied with the transaction (${pop.ms.toFixed(2)} ms).`,
  });

  const replay = input.usedNonces.includes(input.nonce);
  checks.push({
    id: 'replay',
    label: 'Nonce unused',
    severity: 'required',
    ok: !replay,
    detail: replay
      ? 'This recovery nonce has already been spent. Without this rule a recovery transaction could be replayed indefinitely.'
      : `Nonce ${input.nonce.slice(0, 12)}… not seen before. Any fee payer can submit a recovery, so replay protection is load-bearing.`,
  });

  const age = input.now - input.issuedAt;
  checks.push({
    id: 'freshness',
    label: 'Intent is fresh',
    severity: 'required',
    ok: input.expiresAt > input.now && age <= input.network.maxIntentAge,
    detail: `Expires in ${Math.max(0, input.expiresAt - input.now)}s.`,
  });

  checks.push({
    id: 'new-authority',
    label: 'Destination is a valid distinct key',
    severity: 'required',
    ok:
      isValidAddress(input.newAuthority) &&
      input.newAuthority !== input.authority,
    detail:
      'A recovery that moves the authority to itself, or to a malformed key, would burn the account.',
  });

  if (emergency) {
    checks.push({
      id: 'guard',
      label: 'Classical signature requirement',
      severity: 'advisory',
      ok: true,
      bypassed: true,
      detail:
        'Skipped: Ed25519 is withdrawn. Requiring a signature under a broken scheme would make every account unrecoverable by design.',
    });
  } else {
    let edOk = false;
    try {
      edOk = input.ed25519Signature
        ? ed25519Verify(
            input.ed25519Signature,
            input.message,
            base58Decode(input.authority),
          )
        : false;
    } catch {
      edOk = false;
    }
    checks.push({
      id: 'guard',
      label: 'Classical signature requirement',
      severity: 'required',
      ok: edOk,
      detail:
        'Guarded mode: while Ed25519 still works, recovery needs BOTH keys. Someone who steals only the PQ secret cannot move the account.',
    });
  }

  const failed = checks.filter((c) => c.severity === 'required' && !c.ok);
  return {
    ok: failed.length === 0,
    mode: emergency ? 'emergency' : 'guarded',
    checks,
    failed: failed.map((c) => c.label),
    warnings: checks.filter((c) => !c.ok && c.severity === 'advisory').map((c) => c.label),
  };
}

// ---------------------------------------------------------------------------
// Coverage scoring — what the UI shows for an account
// ---------------------------------------------------------------------------

export interface Coverage {
  slots: number;
  activeSlots: number;
  liveAssumptions: string[];
  score: number; // 0..3
  grade: 'unprotected' | 'fragile' | 'resilient';
  headline: string;
  advice: string[];
}

export function coverageFor(
  slots: SlotRecord[],
  network: Network,
): Coverage {
  const live = slots.filter(
    (slot) =>
      slot.status === 'active' && network.health[slot.scheme] !== 'broken',
  );
  const families = assumptionFamilies(live.map((s) => s.scheme));
  const classicalAlive = network.health.ed25519 !== 'broken';

  let score = 0;
  if (live.length >= 1) score = 1;
  if (live.length >= 2 && families.length === 2) score = 2;
  if (live.length >= 3 && families.length === 2) score = 3;

  const advice: string[] = [];
  if (live.length === 0) {
    advice.push(
      'No live recovery key. If Ed25519 is withdrawn today, this account cannot be proven and its assets are gone.',
    );
  }
  if (live.length > 0 && families.length === 1 && families[0] === 'lattice') {
    advice.push(
      'Every live slot is lattice-based. Falcon and ML-DSA share one mathematical family — a lattice break takes both. Add SLH-DSA for an independent assumption.',
    );
  }
  if (live.length === 1) {
    advice.push(
      'One slot means one point of failure. A late-breaking flaw in that single scheme (SIKE and Rainbow both fell late) strands the account.',
    );
  }
  if (!classicalAlive) {
    advice.push(
      network.health.ed25519 === 'broken'
        ? 'Ed25519 is withdrawn. Recover now with a surviving slot, then re-register keys under the new authority.'
        : 'Ed25519 is deprecated. Plan the rotation before it is withdrawn.',
    );
  }

  const grade = score === 0 ? 'unprotected' : score === 1 ? 'fragile' : 'resilient';
  const headline =
    score === 0
      ? 'Unprotected'
      : score === 1
        ? 'Single point of failure'
        : score === 2
          ? 'Two independent assumptions'
          : 'Three-slot coverage';

  return {
    slots: slots.length,
    activeSlots: live.length,
    liveAssumptions: families,
    score,
    grade,
    headline,
    advice,
  };
}

export interface AccountSummary {
  accountSize: number;
  slotSizes: number[];
  authority: string;
}

export function summariseAccount(
  authority: string,
  slots: SlotRecord[],
): AccountSummary {
  const lens = slots.map((s) => base58Decode(s.publicKeyB58).length);
  return {
    accountSize: ACCOUNT_HEADER_LEN + lens.reduce((a, l) => a + slotSize(l), 0),
    slotSizes: lens.map((l) => slotSize(l)),
    authority,
  };
}

export const b58 = { encode: base58Encode, decode: base58Decode };
