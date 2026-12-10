import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_NETWORK,
  RecoverySimulator,
  RuleError,
  decodeAccount,
  recoverAuthorityMessage,
  registerSlotMessage,
} from '../dist/index.js';
import { makeAuthority } from './helpers.mjs';

const scheme = 'falcon-512';
const registry = new Map();

function harness(options = {}) {
  const simulator = new RecoverySimulator({ network: DEFAULT_NETWORK, ...options });
  const provider = simulator.keypair(scheme);
  const authority = makeAuthority();
  let keys = registry.get(scheme);
  if (!keys) {
    keys = provider;
    registry.set(scheme, keys);
  }
  const pq = keys;
  return { simulator, provider, pq, authority };
}

function registerOn(simulator, authority, pq, overrides = {}) {
  const nonce = simulator.nonce();
  const issuedAt = simulator.now();
  const message = registerSlotMessage({
    protocolTag: simulator.protocolTag,
    cluster: simulator.network.cluster,
    authority: authority.address,
    scheme,
    publicKey: pq.publicKey,
    nonce,
    issuedAt,
    expiresAt: issuedAt + 900,
  });
  const result = simulator.register({
    authority: authority.address,
    scheme,
    publicKey: pq.publicKey,
    authoritySignature: authority.sign(message),
    proofOfPossession: pq.sign(message),
    nonce,
    issuedAt,
    expiresAt: issuedAt + 900,
    ...overrides,
  });
  return { result, nonce, issuedAt };
}

describe('simulated program', () => {
  it('registers a slot and writes decodable account bytes', () => {
    const { simulator, pq, authority } = harness();
    const { result } = registerOn(simulator, authority, pq);

    assert.ok(result.report.ok);
    assert.equal(result.account.slots.length, 1);
    assert.equal(result.account.slots[0].status, 'active');
    assert.equal(result.report.mode, 'guarded');

    const written = simulator.accountBytes(authority.address);
    const decoded = decodeAccount(written);
    assert.deepEqual(decoded.slots[0].publicKey, pq.publicKey);
    assert.equal(decoded.rotated, false);
  });

  it('recovers the authority with both signatures', () => {
    const { simulator, pq, authority } = harness();
    registerOn(simulator, authority, pq);
    const next = makeAuthority();
    const nonce = simulator.nonce();
    const issuedAt = simulator.now();
    const reason = 'Rotating';
    const message = recoverAuthorityMessage({
      protocolTag: simulator.protocolTag,
      cluster: simulator.network.cluster,
      authority: authority.address,
      newAuthority: next.address,
      scheme,
      slotIndex: 0,
      nonce,
      issuedAt,
      expiresAt: issuedAt + 900,
      reason,
    });

    const result = simulator.recover({
      authority: authority.address,
      newAuthority: next.address,
      slotIndex: 0,
      pqSignature: pq.sign(message),
      authoritySignature: authority.sign(message),
      nonce,
      issuedAt,
      expiresAt: issuedAt + 900,
      reason,
    });

    assert.ok(result.report.ok);
    assert.equal(result.account.rotated, true);
    assert.equal(result.account.slots[0].status, 'used');
    assert.equal(simulator.account(authority.address), undefined);
    assert.ok(simulator.account(next.address));
  });

  it('will not let the same key rescue twice', () => {
    const { simulator, pq, authority } = harness();
    registerOn(simulator, authority, pq);
    const next = makeAuthority();
    const nonce = simulator.nonce();
    const issuedAt = simulator.now();
    const message = recoverAuthorityMessage({
      protocolTag: simulator.protocolTag,
      cluster: simulator.network.cluster,
      authority: authority.address,
      newAuthority: next.address,
      scheme,
      slotIndex: 0,
      nonce,
      issuedAt,
      expiresAt: issuedAt + 900,
      reason: 'once',
    });
    simulator.recover({
      authority: authority.address,
      newAuthority: next.address,
      slotIndex: 0,
      pqSignature: pq.sign(message),
      authoritySignature: authority.sign(message),
      nonce,
      issuedAt,
      expiresAt: issuedAt + 900,
      reason: 'once',
    });

    assert.throws(
      () =>
        simulator.recover({
          authority: authority.address,
          newAuthority: next.address,
          slotIndex: 0,
          pqSignature: pq.sign(message),
          authoritySignature: authority.sign(message),
          nonce,
          issuedAt,
          expiresAt: issuedAt + 900,
          reason: 'once',
        }),
      /no recovery account/,
    );
  });

  it('rejects a redirect to another destination', () => {
    const { simulator, pq, authority } = harness();
    registerOn(simulator, authority, pq);
    const honest = makeAuthority();
    const attacker = makeAuthority();
    const nonce = simulator.nonce();
    const issuedAt = simulator.now();
    const message = recoverAuthorityMessage({
      protocolTag: simulator.protocolTag,
      cluster: simulator.network.cluster,
      authority: authority.address,
      newAuthority: honest.address,
      scheme,
      slotIndex: 0,
      nonce,
      issuedAt,
      expiresAt: issuedAt + 900,
      reason: 'redirect attempt',
    });

    assert.throws(
      () =>
        simulator.recover({
          authority: authority.address,
          newAuthority: attacker.address,
          slotIndex: 0,
          pqSignature: pq.sign(message),
          authoritySignature: authority.sign(message),
          nonce,
          issuedAt,
          expiresAt: issuedAt + 900,
          reason: 'redirect attempt',
        }),
      (error) => {
        assert.ok(error instanceof RuleError);
        assert.ok(error.failed.includes('PQ recovery signature') || error.failed.includes('Signed message matches the fields'));
        return true;
      },
    );
  });

  it('turns guard enforcement off when Ed25519 is withdrawn', () => {
    const network = { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, ed25519: 'broken' } };
    const { simulator, pq, authority } = harness({ network });
    registerOn(simulator, authority, pq);
    const next = makeAuthority();
    const nonce = simulator.nonce();
    const issuedAt = simulator.now();
    const message = recoverAuthorityMessage({
      protocolTag: simulator.protocolTag,
      cluster: simulator.network.cluster,
      authority: authority.address,
      newAuthority: next.address,
      scheme,
      slotIndex: 0,
      nonce,
      issuedAt,
      expiresAt: issuedAt + 900,
      reason: 'emergency',
    });

    const result = simulator.recover({
      authority: authority.address,
      newAuthority: next.address,
      slotIndex: 0,
      pqSignature: pq.sign(message),
      nonce,
      issuedAt,
      expiresAt: issuedAt + 900,
      reason: 'emergency',
    });
    assert.ok(result.report.ok);
    assert.equal(result.report.mode, 'emergency');
    assert.equal(result.report.checks.find((check) => check.id === 'guard').bypassed, true);
  });

  it('refuses a second slot for the same scheme, and reports every account for scanning', () => {
    const { simulator, pq, authority } = harness();
    registerOn(simulator, authority, pq);
    assert.throws(() => registerOn(simulator, authority, pq), RuleError);

    const fleet = simulator.fleet();
    assert.equal(fleet.length, 1);
    assert.equal(fleet[0].address, authority.address);
    assert.equal(fleet[0].slots[0].scheme, scheme);
  });

  it('exposes the canonical message it built', () => {
    const { simulator, pq, authority } = harness();
    const { result } = registerOn(simulator, authority, pq);
    assert.match(result.message, /^bobquantum\/v1\/register-slot/);
    assert.ok(result.message.includes(authority.address));
  });
});
