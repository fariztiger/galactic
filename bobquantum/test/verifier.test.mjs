import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_NETWORK,
  MAX_SLOTS,
  RuleError,
  coverageFor,
  createProvider,
  recoverAuthorityMessage,
  registerSlotMessage,
  requireValid,
  verifyRecovery,
  verifyRegistration,
} from '../dist/index.js';
import { makeAuthority } from './helpers.mjs';

const provider = createProvider('falcon-512');
const pq = provider.keygen();
const authority = makeAuthority();
const now = 1_800_000_000;

function registration(overrides = {}) {
  const nonce = '00112233445566778899aabbccddeeff';
  const message = registerSlotMessage({
    cluster: 'devnet',
    authority: authority.address,
    scheme: 'falcon-512',
    publicKey: pq.publicKey,
    nonce,
    issuedAt: now,
    expiresAt: now + 900,
  });
  return {
    network: DEFAULT_NETWORK,
    authority: authority.address,
    scheme: 'falcon-512',
    publicKey: pq.publicKey,
    message,
    authoritySignature: authority.sign(message),
    proofOfPossession: provider.sign(new TextEncoder().encode(message), pq.secretKey),
    nonce,
    issuedAt: now,
    expiresAt: now + 900,
    existingSlots: [],
    now,
    ...overrides,
  };
}

function failed(report) {
  return report.failed;
}

describe('registration rules', () => {
  it('accepts a well-formed registration', () => {
    const report = verifyRegistration(registration());
    assert.ok(report.ok, report.failed.join(', '));
    assert.equal(report.mode, 'guarded');
    assert.equal(report.checks.filter((check) => check.severity === 'required').length, 8);
    assert.deepEqual(report.warnings, []);
  });

  it('rejects a message for another protocol tag', () => {
    const input = registration({ protocolTag: 'lifeline/v1' });
    assert.ok(failed(verifyRegistration(input)).includes('Signed message matches the fields'));
  });

  it('rejects a message whose first line claims another instruction', () => {
    const input = registration();
    input.message = input.message.replace('register-slot', 'recover-authority');
    assert.ok(failed(verifyRegistration(input)).includes('Domain separation'));
  });

  it('rejects a tampered body even when the domain line is intact', () => {
    const input = registration();
    input.message = input.message.replace('cluster=devnet', 'cluster=mainnet-beta');
    const failures = failed(verifyRegistration(input));
    assert.ok(failures.includes('Signed message matches the fields'));
    // Both signatures were made over the original bytes, so they break too.
    assert.ok(failures.includes('Current authority signed'));
    assert.ok(failures.includes('Proof of possession of the PQ key'));
  });

  it('rejects a missing or wrong authority signature', () => {
    assert.ok(failed(verifyRegistration(registration({ authoritySignature: undefined }))).includes('Current authority signed'));
    const stranger = makeAuthority();
    const input = registration();
    assert.ok(failed(verifyRegistration({ ...input, authoritySignature: stranger.sign(input.message) })).includes('Current authority signed'));
  });

  it('requires proof of possession', () => {
    const other = provider.keygen();
    const input = registration();
    const signature = provider.sign(new TextEncoder().encode(input.message), other.secretKey);
    assert.ok(failed(verifyRegistration({ ...input, proofOfPossession: signature })).includes('Proof of possession of the PQ key'));
  });

  it('rejects a withdrawn scheme', () => {
    const input = registration({ network: { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, 'falcon-512': 'broken' } } });
    assert.ok(failed(verifyRegistration(input)).includes('Scheme accepted by the network'));
  });

  it('accepts a deprecated scheme but keeps it usable', () => {
    const input = registration({ network: { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, 'falcon-512': 'deprecated' } } });
    assert.ok(verifyRegistration(input).ok);
  });

  it('rejects stale and future-dated intents', () => {
    const stale = registration({ issuedAt: now - 5_000, expiresAt: now - 4_000 });
    assert.ok(failed(verifyRegistration(stale)).includes('Intent is fresh'));

    const future = registration({ issuedAt: now + 5_000, expiresAt: now + 6_000 });
    assert.ok(failed(verifyRegistration(future)).includes('Intent is fresh'));
  });

  it('refuses a second live slot for the same scheme', () => {
    const input = registration({ existingSlots: [{ scheme: 'falcon-512', status: 'active' }] });
    assert.ok(failed(verifyRegistration(input)).includes('No live slot for this scheme'));
  });

  it('allows re-registering after the slot is spent or retired', () => {
    for (const status of ['used', 'retired']) {
      const input = registration({ existingSlots: [{ scheme: 'falcon-512', status }] });
      assert.ok(verifyRegistration(input).ok, status);
    }
  });

  it(`refuses more than ${MAX_SLOTS} slots`, () => {
    const input = registration({
      existingSlots: [
        { scheme: 'ml-dsa-44', status: 'active' },
        { scheme: 'ml-dsa-65', status: 'active' },
        { scheme: 'slh-dsa-sha2-128s', status: 'active' },
        { scheme: 'falcon-1024', status: 'active' },
      ],
    });
    assert.ok(failed(verifyRegistration(input)).includes('Slot capacity'));
  });
});

describe('recovery rules', () => {
  const newAuthority = makeAuthority();
  const slot = { scheme: 'falcon-512', status: 'active', publicKey: pq.publicKey };

  function recovery(overrides = {}) {
    const nonce = 'ffeeddccbbaa99887766554433221100';
    const reason = 'Lost device';
    const message = recoverAuthorityMessage({
      cluster: 'devnet',
      authority: authority.address,
      newAuthority: newAuthority.address,
      scheme: 'falcon-512',
      slotIndex: 0,
      nonce,
      issuedAt: now,
      expiresAt: now + 900,
      reason,
    });
    return {
      network: DEFAULT_NETWORK,
      authority: authority.address,
      newAuthority: newAuthority.address,
      slot,
      slotIndex: 0,
      message,
      pqSignature: provider.sign(new TextEncoder().encode(message), pq.secretKey),
      authoritySignature: authority.sign(message),
      nonce,
      issuedAt: now,
      expiresAt: now + 900,
      reason,
      usedNonces: [],
      now,
      ...overrides,
    };
  }

  it('accepts a well-formed guarded recovery', () => {
    const report = verifyRecovery(recovery());
    assert.ok(report.ok, report.failed.join(', '));
    assert.equal(report.mode, 'guarded');
    const guard = report.checks.find((check) => check.id === 'guard');
    assert.equal(guard.severity, 'required');
    assert.equal(guard.bypassed, undefined);
  });

  it('refuses a recovery that only holds the PQ key while Ed25519 works', () => {
    const report = verifyRecovery(recovery({ authoritySignature: undefined }));
    assert.ok(!report.ok);
    assert.deepEqual(failed(report), ['Classical signature requirement']);
  });

  it('refuses a PQ signature over a different message', () => {
    const input = recovery();
    const other = recoverAuthorityMessage({
      cluster: 'devnet',
      authority: authority.address,
      newAuthority: newAuthority.address,
      scheme: 'falcon-512',
      slotIndex: 0,
      nonce: input.nonce,
      issuedAt: now,
      expiresAt: now + 900,
      reason: 'Different reason',
    });
    assert.ok(failed(verifyRecovery({ ...input, pqSignature: provider.sign(new TextEncoder().encode(other), pq.secretKey) })).includes('PQ recovery signature'));
  });

  it('refuses a slot that is spent or retired', () => {
    for (const status of ['used', 'retired']) {
      const report = verifyRecovery(recovery({ slot: { ...slot, status } }));
      assert.ok(failed(report).includes('Slot exists and is active'), status);
    }
    assert.ok(failed(verifyRecovery(recovery({ slot: undefined }))).includes('Slot exists and is active'));
  });

  it('refuses a withdrawn scheme even with a valid signature', () => {
    const network = { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, 'falcon-512': 'broken' } };
    assert.ok(failed(verifyRecovery(recovery({ network }))).includes('Scheme still accepted'));
  });

  it('refuses a replayed nonce', () => {
    const input = recovery();
    assert.ok(failed(verifyRecovery({ ...input, usedNonces: [input.nonce] })).includes('Nonce unused'));
  });

  it('refuses a destination that is malformed or unchanged', () => {
    assert.ok(failed(verifyRecovery(recovery({ newAuthority: 'not base58!' }))).includes('Destination is a valid distinct key'));
    assert.ok(failed(verifyRecovery(recovery({ newAuthority: authority.address }))).includes('Destination is a valid distinct key'));
  });

  it('refuses an expired intent', () => {
    const input = recovery({ issuedAt: now - 5_000, expiresAt: now - 1 });
    assert.ok(failed(verifyRecovery(input)).includes('Intent is fresh'));
  });

  it('switches to PQ-only once Ed25519 is withdrawn, and says so', () => {
    const network = { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, ed25519: 'broken' } };
    const report = verifyRecovery(recovery({ network, authoritySignature: undefined }));
    assert.ok(report.ok, report.failed.join(', '));
    assert.equal(report.mode, 'emergency');
    const guard = report.checks.find((check) => check.id === 'guard');
    assert.equal(guard.bypassed, true);
    assert.equal(guard.ok, true);
  });

  it('requireValid throws a RuleError carrying the failed labels', () => {
    assert.throws(() => requireValid(verifyRecovery(recovery({ usedNonces: ['ffeeddccbbaa99887766554433221100'] }))), RuleError);
    assert.doesNotThrow(() => requireValid(verifyRecovery(recovery())));
  });
});

describe('coverage scoring', () => {
  it('scores an unprotected account zero', () => {
    const coverage = coverageFor([]);
    assert.equal(coverage.score, 0);
    assert.equal(coverage.grade, 'unprotected');
    assert.ok(coverage.advice.length > 0);
  });

  it('scores one slot as fragile', () => {
    const coverage = coverageFor([{ scheme: 'ml-dsa-44', status: 'active' }]);
    assert.equal(coverage.score, 1);
    assert.equal(coverage.grade, 'fragile');
    assert.deepEqual(coverage.liveAssumptions, ['lattice']);
  });

  it('does not count two lattice schemes as diversification', () => {
    const coverage = coverageFor([
      { scheme: 'falcon-512', status: 'active' },
      { scheme: 'ml-dsa-44', status: 'active' },
    ]);
    assert.equal(coverage.score, 1);
    assert.ok(coverage.advice.some((line) => /lattice/.test(line)));
  });

  it('rewards a hash-based backup', () => {
    const coverage = coverageFor([
      { scheme: 'ml-dsa-44', status: 'active' },
      { scheme: 'slh-dsa-sha2-128s', status: 'active' },
    ]);
    assert.equal(coverage.score, 2);
    assert.deepEqual([...coverage.liveAssumptions].sort(), ['hash-based', 'lattice']);
  });

  it('caps at three with lattice plus hash plus a third slot', () => {
    const coverage = coverageFor([
      { scheme: 'ml-dsa-44', status: 'active' },
      { scheme: 'slh-dsa-sha2-128s', status: 'active' },
      { scheme: 'falcon-512', status: 'active' },
    ]);
    assert.equal(coverage.score, 3);
    assert.equal(coverage.grade, 'resilient');
  });

  it('flags slots that cannot fit one transaction, and ignores dead schemes', () => {
    const coverage = coverageFor([
      { scheme: 'slh-dsa-sha2-128s', status: 'active' },
      { scheme: 'ml-dsa-65', status: 'active' },
    ]);
    assert.deepEqual([...coverage.oversizeSlots].sort(), ['ml-dsa-65', 'slh-dsa-sha2-128s']);
    assert.ok(coverage.advice.some((line) => /cannot fit in one transaction/.test(line)));

    const broken = { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, 'ml-dsa-65': 'broken' } };
    assert.equal(coverageFor([{ scheme: 'ml-dsa-65', status: 'active' }], broken).score, 0);
  });

  it('ignores spent and retired slots', () => {
    const coverage = coverageFor([
      { scheme: 'falcon-512', status: 'used' },
      { scheme: 'ml-dsa-44', status: 'retired' },
    ]);
    assert.equal(coverage.activeSlots, 0);
    assert.equal(coverage.pastSlots, 2);
  });
});
