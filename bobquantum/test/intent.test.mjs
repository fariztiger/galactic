import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  INTENT_FIELDS,
  INTENT_VERSION,
  decodeIntent,
  encodeIntent,
  isExpired,
  normalizeIntent,
} from '../dist/index.js';

const intent = {
  cluster: 'devnet',
  programId: 'DuGc4wLZUHdbtrXt7wPHPsfDxrVhWdQsXLmHqvxeXwgy',
  vault: 'HA9gPXs4pSLQE6D5Y6GVCxwhf6nL8yDKEj1e2yUmtyG2',
  action: 'withdraw',
  destination: '3vkhiqt4T35YUbQLkYqUhEMvF9vAMXHcDiqbPpGbkfft',
  asset: 'SOL',
  amount: '1000',
  nonce: '00112233445566778899aabbccddeeff',
  expiresAt: 1_700_000_900,
};

describe('intent canonicalisation', () => {
  it('regression: a numeric amount is rejected, not coerced', () => {
    // The 0.1.0-alpha.1 bug: /^[0-9]+$/ tested against 1000 coerces to "1000",
    // so `{amount: 1000}` and `{amount: "1000"}` produced different bytes for
    // what the caller thought was one intent. The typeof guard is the fix.
    assert.throws(() => normalizeIntent({ ...intent, amount: 1000 }), /must be a canonical unsigned integer string/);
    assert.throws(() => normalizeIntent({ ...intent, amount: 0 }), TypeError);
    assert.throws(() => normalizeIntent({ ...intent, amount: null }), TypeError);
    assert.equal(normalizeIntent({ ...intent, amount: '1000' }).amount, '1000');
  });

  it('rejects non-canonical integer strings', () => {
    for (const amount of ['01', '-1', '1.0', '1e3', ' 1', '', '0x10', '1 000']) {
      assert.throws(() => normalizeIntent({ ...intent, amount }), /canonical unsigned integer string/, amount);
    }
    assert.equal(normalizeIntent({ ...intent, amount: '0' }).amount, '0');
  });

  it('rejects an amount beyond 256 bits', () => {
    assert.throws(() => normalizeIntent({ ...intent, amount: '1'.repeat(79) }), /256 bits/);
  });

  it('is independent of object key order', () => {
    const shuffled = Object.fromEntries(Object.entries(intent).reverse());
    assert.deepEqual(encodeIntent(normalizeIntent(shuffled)), encodeIntent(normalizeIntent(intent)));
  });

  it('trims surrounding whitespace but keeps inner content', () => {
    assert.equal(normalizeIntent({ ...intent, asset: '  SOL  ' }).asset, 'SOL');
  });

  it('requires every string field and a positive expiry', () => {
    for (const key of ['cluster', 'programId', 'vault', 'action', 'destination', 'asset', 'nonce']) {
      assert.throws(() => normalizeIntent({ ...intent, [key]: '' }), TypeError, key);
      assert.throws(() => normalizeIntent({ ...intent, [key]: undefined }), TypeError, key);
    }
    assert.throws(() => normalizeIntent({ ...intent, expiresAt: 0 }), TypeError);
    assert.throws(() => normalizeIntent({ ...intent, expiresAt: 1.5 }), TypeError);
  });

  it('freezes the normalised intent', () => {
    const normalised = normalizeIntent(intent);
    assert.ok(Object.isFrozen(normalised));
  });
});

describe('intent encoding', () => {
  it('round-trips through bytes and re-validates on decode', () => {
    const encoded = encodeIntent(normalizeIntent(intent));
    assert.deepEqual(decodeIntent(encoded), normalizeIntent(intent));
  });

  it('declares a version and a fixed field order', () => {
    assert.equal(INTENT_VERSION, 'BobQuantum:authorization:v1');
    assert.deepEqual([...INTENT_FIELDS].slice(0, 3), ['cluster', 'programId', 'vault']);
    assert.ok(INTENT_FIELDS.includes('amount'));
  });

  it('changes bytes when one field changes', () => {
    const base = encodeIntent(normalizeIntent(intent));
    const changed = encodeIntent(normalizeIntent({ ...intent, amount: '1001' }));
    assert.notDeepEqual(base, changed);
  });

  it('rejects a truncated payload', () => {
    const encoded = encodeIntent(normalizeIntent(intent));
    assert.throws(() => decodeIntent(encoded.subarray(0, encoded.length - 3)), TypeError);
  });

  it('knows when an intent has expired', () => {
    const normalised = normalizeIntent(intent);
    assert.ok(isExpired(normalised, intent.expiresAt + 1));
    assert.ok(!isExpired(normalised, intent.expiresAt - 1));
  });
});
