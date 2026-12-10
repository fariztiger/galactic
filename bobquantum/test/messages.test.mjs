import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_PROTOCOL_TAG,
  PROGRAM_ID,
  messageField,
  messageKind,
  pqKeyHash,
  recoverAuthorityMessage,
  registerSlotMessage,
} from '../dist/index.js';

const publicKey = new Uint8Array(32).fill(2);
const base = {
  cluster: 'devnet',
  authority: 'HA9gPXs4pSLQE6D5Y6GVCxwhf6nL8yDKEj1e2yUmtyG2',
  scheme: 'falcon-512',
  publicKey,
  nonce: '00112233445566778899aabbccddeeff',
  issuedAt: 1_700_000_000,
  expiresAt: 1_700_000_900,
};

describe('registration message', () => {
  it('is byte-exact and line-ordered', () => {
    assert.equal(
      registerSlotMessage(base),
      [
        'bobquantum/v1/register-slot',
        'cluster=devnet',
        `program=${PROGRAM_ID}`,
        'authority=HA9gPXs4pSLQE6D5Y6GVCxwhf6nL8yDKEj1e2yUmtyG2',
        'scheme=falcon-512',
        `pq_key=${pqKeyHash(publicKey)}`,
        'nonce=00112233445566778899aabbccddeeff',
        'issued_at=1700000000',
        'expires_at=1700000900',
      ].join('\n'),
    );
  });

  it('commits to the key by hash, never by embedding 897 bytes', () => {
    const message = registerSlotMessage(base);
    assert.ok(message.length < 400);
    assert.ok(message.includes(pqKeyHash(publicKey)));
  });

  it('changes when any field changes', () => {
    const variants = [
      { ...base, cluster: 'mainnet-beta' },
      { ...base, scheme: 'ml-dsa-44' },
      { ...base, nonce: 'ffeeddccbbaa99887766554433221100' },
      { ...base, issuedAt: base.issuedAt + 1 },
      { ...base, expiresAt: base.expiresAt + 1 },
    ];
    const originals = new Set([registerSlotMessage(base)]);
    for (const variant of variants) {
      const message = registerSlotMessage(variant);
      assert.ok(!originals.has(message), JSON.stringify(variant).slice(0, 60));
      originals.add(message);
    }
  });

  it('keeps the protocol tag overridable for compatibility', () => {
    assert.equal(messageKind(registerSlotMessage({ ...base, protocolTag: 'lifeline/v1' })), 'lifeline/v1/register-slot');
    assert.equal(DEFAULT_PROTOCOL_TAG, 'bobquantum/v1');
  });
});

describe('recovery message', () => {
  const recovery = {
    cluster: 'devnet',
    authority: base.authority,
    newAuthority: '3vkhiqt4T35YUbQLkYqUhEMvF9vAMXHcDiqbPpGbkfft',
    scheme: 'falcon-512',
    slotIndex: 2,
    nonce: base.nonce,
    issuedAt: base.issuedAt,
    expiresAt: base.expiresAt,
    reason: 'Lost device',
  };

  it('names the destination and the slot', () => {
    const message = recoverAuthorityMessage(recovery);
    assert.equal(messageKind(message), 'bobquantum/v1/recover-authority');
    assert.equal(messageField(message, 'new_authority'), recovery.newAuthority);
    assert.equal(messageField(message, 'slot'), '2');
    assert.equal(messageField(message, 'reason'), 'Lost device');
  });

  it('cannot be confused with a registration message', () => {
    const registration = registerSlotMessage(base);
    const recovered = recoverAuthorityMessage(recovery);
    assert.notEqual(messageKind(registration), messageKind(recovered));
    assert.ok(!recovered.includes('/register-slot'));
  });

  it('binds the destination, so editing the transaction breaks the signature', () => {
    const honest = recoverAuthorityMessage(recovery);
    const hijacked = recoverAuthorityMessage({ ...recovery, newAuthority: '11111111111111111111111111111111' });
    assert.notEqual(honest, hijacked);
  });

  it('messageField returns undefined for absent keys', () => {
    assert.equal(messageField(recoverAuthorityMessage(recovery), 'public_key'), undefined);
  });
});
