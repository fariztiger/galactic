/**
 * Verifier tests — one per rule, and the adversarial case each rule exists for.
 *
 * If a rule stops being enforced these tests fail, which is the point: the
 * security of the design lives in this list, not in the UI copy.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_NETWORK,
  coverageFor,
  verifyRecovery,
  verifyRegistration,
  type Network,
  type SlotRecord,
} from '../src/lib/registry';
import { pqKeyHash, recoverMessage, registerMessage } from '../src/lib/protocol';
import { pqKeygen, pqSign, type PqSchemeId } from '../src/lib/schemes';
import { base58Encode, utf8 } from '../src/lib/bytes';
import { authorityFromMnemonic, ed25519Sign, generateMnemonic } from '../src/lib/wallet';

const NOW = 1_800_000_000;
const NONCE = '00112233445566778899aabbccddeeff';

interface Fixture {
  authority: { address: string; secretSeed: Uint8Array; publicKey: Uint8Array };
  scheme: PqSchemeId;
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  message: string;
  edSig: Uint8Array;
  pqSig: Uint8Array;
}

async function fixture(scheme: PqSchemeId = 'falcon-512'): Promise<Fixture> {
  const authority = authorityFromMnemonic(generateMnemonic(12));
  const { publicKey, secretKey } = await pqKeygen(scheme);
  const message = registerMessage({
    authority: authority.address,
    scheme,
    publicKey,
    nonce: NONCE,
    issuedAt: NOW,
    expiresAt: NOW + 600,
  });
  const edSig = ed25519Sign(authority.secretSeed, message);
  const { signature } = await pqSign(scheme, utf8(message), secretKey);
  return { authority, scheme, publicKey, secretKey, message, edSig, pqSig: signature };
}

function registerInput(f: Fixture, overrides: Partial<Parameters<typeof verifyRegistration>[0]> = {}) {
  return {
    network: DEFAULT_NETWORK,
    authority: f.authority.address,
    message: f.message,
    scheme: f.scheme,
    publicKey: f.publicKey,
    ed25519Signature: f.edSig,
    pqSignature: f.pqSig,
    nonce: NONCE,
    issuedAt: NOW,
    expiresAt: NOW + 600,
    existingSlots: [] as SlotRecord[],
    now: NOW + 5,
    ...overrides,
  };
}

function slotFrom(f: Fixture): SlotRecord {
  return {
    scheme: f.scheme,
    status: 'active',
    publicKeyB58: base58Encode(f.publicKey),
    keyHash: pqKeyHash(f.publicKey),
    nonce: NONCE,
    registeredAt: NOW,
    lastUsedAt: 0,
  };
}


const failedIds = (checks: { id: string; ok: boolean; severity: string }[]) =>
  checks.filter((c) => c.severity === 'required' && !c.ok).map((c) => c.id);

describe('registration rules', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });

  it('accepts a correctly dual-signed registration', () => {
    const report = verifyRegistration(registerInput(f));
    expect(report.ok).toBe(true);
    expect(report.failed).toEqual([]);
    expect(report.mode).toBe('guarded');
    expect(report.checks).toHaveLength(8);
  });

  it('rejects a missing or wrong classical signature', () => {
    const bad = new Uint8Array(f.edSig);
    bad[10] ^= 0xff;
    expect(failedIds(verifyRegistration(registerInput(f, { ed25519Signature: bad })).checks)).toContain(
      'authority',
    );
    // A signature from a different key must not authorise registration.
    const other = authorityFromMnemonic(generateMnemonic(12));
    const wrongSigner = ed25519Sign(other.secretSeed, f.message);
    expect(
      verifyRegistration(registerInput(f, { ed25519Signature: wrongSigner })).ok,
    ).toBe(false);
  });

  it('rejects a failed proof of possession', () => {
    const bad = new Uint8Array(f.pqSig);
    bad[bad.length - 2] ^= 0x01;
    const report = verifyRegistration(registerInput(f, { pqSignature: bad }));
    expect(report.ok).toBe(false);
    expect(report.failed).toEqual(['Proof of possession of PQ key']);
  });

  it('rejects a proof of possession that does not bind the registered key', async () => {
    // Attacker holds key B, and signs the *same text* that commits to key A.
    // The PoP verifies against B — but the message binds A, so the binding rule
    // is what stops the swap. Without it, the commitment is decorative.
    const other = await pqKeygen('falcon-512');
    const { signature } = await pqSign(f.scheme, utf8(f.message), other.secretKey);
    const report = verifyRegistration(
      registerInput(f, { publicKey: other.publicKey, pqSignature: signature }),
    );
    expect(report.ok).toBe(false);
    expect(report.failed).toEqual(['Signed message matches the fields']);
  });

  it('rejects registration under a withdrawn scheme', async () => {
    const network: Network = {
      ...DEFAULT_NETWORK,
      health: { ...DEFAULT_NETWORK.health, 'falcon-512': 'broken' },
    };
    const report = verifyRegistration(registerInput(f, { network }));
    expect(report.ok).toBe(false);
    expect(report.failed).toEqual(['Scheme accepted by network']);
  });

  it('allows a deprecated scheme but does not celebrate it', async () => {
    const network: Network = {
      ...DEFAULT_NETWORK,
      health: { ...DEFAULT_NETWORK.health, 'falcon-512': 'deprecated' },
    };
    expect(verifyRegistration(registerInput(f, { network })).ok).toBe(true);
  });

  it('rejects a duplicate live slot for the same scheme', () => {
    const report = verifyRegistration(registerInput(f, { existingSlots: [slotFrom(f)] }));
    expect(report.ok).toBe(false);
    expect(report.failed).toEqual(['No live slot for this scheme']);
  });

  it('allows a new slot when the old one was consumed', () => {
    const used = { ...slotFrom(f), status: 'used' as const };
    expect(verifyRegistration(registerInput(f, { existingSlots: [used] })).ok).toBe(true);
  });

  it('rejects a stale intent', () => {
    expect(verifyRegistration(registerInput(f, { now: NOW + 5000 })).ok).toBe(false);
    expect(
      failedIds(verifyRegistration(registerInput(f, { now: NOW + 5000 })).checks),
    ).toContain('freshness');
  });

  it('rejects an intent that claims to be issued in the future', () => {
    expect(verifyRegistration(registerInput(f, { now: NOW - 300 })).ok).toBe(false);
  });

  it('rejects a recovery message replayed into the register slot', () => {
    const foreign = recoverMessage({
      authority: f.authority.address,
      newAuthority: f.authority.address,
      scheme: f.scheme,
      slotIndex: 0,
      nonce: NONCE,
      issuedAt: NOW,
      expiresAt: NOW + 600,
      reason: 'x',
    });
    const report = verifyRegistration(
      registerInput(f, {
        message: foreign,
        ed25519Signature: ed25519Sign(f.authority.secretSeed, foreign),
        pqSignature: f.pqSig,
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.failed).toContain('Domain separation');
  });

  it('rejects a slot count past capacity', () => {
    const existing = [1, 2, 3, 4].map((i) => ({
      ...slotFrom(f),
      scheme: 'ml-dsa-44' as PqSchemeId,
      nonce: `${i}`,
    }));
    expect(
      verifyRegistration(registerInput(f, { existingSlots: existing as SlotRecord[] })).ok,
    ).toBe(false);
  });
});

describe('recovery rules', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });

  async function recoveryInput(
    overrides: Partial<Parameters<typeof verifyRecovery>[0]> = {},
    network: Network = DEFAULT_NETWORK,
  ) {
    const newAuthority = authorityFromMnemonic(generateMnemonic(12));
    const message = recoverMessage({
      authority: f.authority.address,
      newAuthority: newAuthority.address,
      scheme: f.scheme,
      slotIndex: 0,
      nonce: NONCE,
      issuedAt: NOW,
      expiresAt: NOW + 600,
      reason: 'drill',
    });
    const { signature } = await pqSign(f.scheme, utf8(message), f.secretKey);
    const edSig = ed25519Sign(f.authority.secretSeed, message);
    return {
      network,
      authority: f.authority.address,
      newAuthority: newAuthority.address,
      slot: slotFrom(f),
      slotIndex: 0,
      message,
      pqSignature: signature,
      ed25519Signature: edSig,
      nonce: NONCE,
      issuedAt: NOW,
      expiresAt: NOW + 600,
      reason: 'drill',
      usedNonces: [] as string[],
      now: NOW + 5,
      ...overrides,
    } as Parameters<typeof verifyRecovery>[0];
  }

  it('requires both signatures while Ed25519 works', async () => {
    const withBoth = await recoveryInput();
    const report = verifyRecovery(withBoth);
    expect(report.ok).toBe(true);
    expect(report.mode).toBe('guarded');
    expect(report.checks.find((c) => c.id === 'guard')?.ok).toBe(true);
  });

  it('refuses a PQ-only recovery while Ed25519 still works', async () => {
    const input = await recoveryInput({ ed25519Signature: undefined });
    const report = verifyRecovery(input);
    expect(report.ok).toBe(false);
    expect(report.failed).toEqual(['Classical signature requirement']);
  });

  it('accepts a PQ-only recovery once Ed25519 is withdrawn', async () => {
    const network: Network = {
      ...DEFAULT_NETWORK,
      health: { ...DEFAULT_NETWORK.health, ed25519: 'broken' },
    };
    const input = await recoveryInput({ ed25519Signature: undefined }, network);
    const report = verifyRecovery(input);
    expect(report.ok).toBe(true);
    expect(report.mode).toBe('emergency');
    expect(report.checks.find((c) => c.id === 'guard')?.bypassed).toBe(true);
  });

  it('refuses recovery under a withdrawn PQ scheme — the multi-slot argument', async () => {
    const network: Network = {
      ...DEFAULT_NETWORK,
      health: {
        ...DEFAULT_NETWORK.health,
        ed25519: 'broken',
        'falcon-512': 'broken',
      },
    };
    const input = await recoveryInput({ ed25519Signature: undefined }, network);
    const report = verifyRecovery(input);
    expect(report.ok).toBe(false);
    expect(report.failed).toEqual(['Scheme still accepted']);
  });

  it('refuses a consumed slot', async () => {
    const input = await recoveryInput({ slot: { ...slotFrom(f), status: 'used' } });
    expect(verifyRecovery(input).ok).toBe(false);
    expect(verifyRecovery(input).failed).toEqual(['Slot is active']);
  });

  it('refuses a replayed nonce', async () => {
    const input = await recoveryInput({ usedNonces: [NONCE] });
    expect(verifyRecovery(input).failed).toEqual(['Nonce unused']);
  });

  it('refuses a tampered PQ signature', async () => {
    const input = await recoveryInput();
    const bad = new Uint8Array(input.pqSignature);
    bad[0] ^= 0xff;
    expect(verifyRecovery({ ...input, pqSignature: bad }).ok).toBe(false);
  });

  it('refuses rotating an account onto itself', async () => {
    const input = await recoveryInput();
    expect(verifyRecovery({ ...input, newAuthority: input.authority }).ok).toBe(false);
    expect(verifyRecovery({ ...input, newAuthority: 'not-an-address' }).failed).toContain(
      'Destination is a valid distinct key',
    );
  });

  it('refuses an expired recovery intent', async () => {
    const input = await recoveryInput();
    expect(verifyRecovery({ ...input, now: NOW + 601 }).failed).toContain('Intent is fresh');
  });

  it('binds the destination authority into the signature', async () => {
    const input = await recoveryInput();
    const other = authorityFromMnemonic(generateMnemonic(12)).address;
    // Swapping the destination invalidates the signature.
    expect(verifyRecovery({ ...input, newAuthority: other }).ok).toBe(false);
  });
});

describe('coverage model', () => {
  const base: SlotRecord = {
    scheme: 'falcon-512',
    status: 'active',
    publicKeyB58: 'x',
    keyHash: 'y',
    nonce: 'z',
    registeredAt: 0,
    lastUsedAt: 0,
  };

  it('grades an unprotected account', () => {
    const coverage = coverageFor([], DEFAULT_NETWORK);
    expect(coverage.score).toBe(0);
    expect(coverage.grade).toBe('unprotected');
  });

  it('grades one lattice slot as fragile', () => {
    const coverage = coverageFor([base], DEFAULT_NETWORK);
    expect(coverage.score).toBe(1);
    expect(coverage.advice.join(' ')).toContain('lattice');
  });

  it('rewards two independent families', () => {
    const coverage = coverageFor(
      [base, { ...base, scheme: 'slh-dsa-128s' }],
      DEFAULT_NETWORK,
    );
    expect(coverage.score).toBe(2);
    expect(coverage.liveAssumptions.sort()).toEqual(['hash', 'lattice']);
  });

  it('does not reward two lattice schemes as diversification', () => {
    const coverage = coverageFor(
      [base, { ...base, scheme: 'ml-dsa-44' }],
      DEFAULT_NETWORK,
    );
    expect(coverage.score).toBe(1);
    expect(coverage.liveAssumptions).toEqual(['lattice']);
  });

  it('drops coverage when a scheme is withdrawn', () => {
    const network: Network = {
      ...DEFAULT_NETWORK,
      health: { ...DEFAULT_NETWORK.health, 'falcon-512': 'broken' },
    };
    expect(coverageFor([base], network).score).toBe(0);
  });
});
