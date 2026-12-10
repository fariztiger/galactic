import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  base58Decode,
  base58Encode,
  bytesToHex,
  hexToBytes,
  isSolanaAddress,
  randomBytes,
  shorten,
  utf8,
  fromUtf8,
  equalConstantTime,
} from '../dist/index.js';

describe('base58', () => {
  it('matches the canonical Bitcoin vectors', () => {
    assert.equal(bytesToHex(base58Decode('1')), '00');
    assert.equal(bytesToHex(base58Decode('11')), '0000');
    assert.equal(base58Encode(new Uint8Array(32)), '1'.repeat(32));
    assert.equal(base58Encode(utf8('Hello World!')), '2NEpo7TZRRrLZSi2U');
    assert.equal(fromUtf8(base58Decode('2NEpo7TZRRrLZSi2U')), 'Hello World!');
  });

  it('round-trips random 32-byte values', () => {
    for (let i = 0; i < 25; i++) {
      const value = randomBytes(32);
      assert.deepEqual(base58Decode(base58Encode(value)), value);
    }
  });

  it('rejects characters outside the alphabet', () => {
    assert.throws(() => base58Decode('0OIl'), TypeError);
  });
});

describe('hex', () => {
  it('round-trips and normalises case', () => {
    const value = randomBytes(16);
    assert.deepEqual(hexToBytes(bytesToHex(value).toUpperCase()), value);
  });

  it('rejects odd-length and non-hex input', () => {
    assert.throws(() => hexToBytes('abc'), TypeError);
    assert.throws(() => hexToBytes('zz'), TypeError);
  });
});

describe('solana addresses', () => {
  it('accepts a 32-byte base58 key and rejects everything else', () => {
    assert.ok(isSolanaAddress(base58Encode(randomBytes(32))));
    assert.ok(!isSolanaAddress(''));
    assert.ok(!isSolanaAddress('0OIl'));
    assert.ok(!isSolanaAddress(base58Encode(randomBytes(31))));
    assert.ok(!isSolanaAddress(42));
  });
});

describe('misc', () => {
  it('shorten keeps a readable prefix and suffix', () => {
    assert.equal(shorten('AAAAAAAAAAAAAAAABBBBBBBBBBBBBBBB', 6, 4), 'AAAAAA…BBBB');
  });

  it('constant-time comparison still answers correctly', () => {
    assert.ok(equalConstantTime('abc', 'abc'));
    assert.ok(!equalConstantTime('abc', 'abd'));
    assert.ok(!equalConstantTime('abc', 'abcd'));
  });

  it('randomBytes returns the requested length and fresh values', () => {
    const a = randomBytes(32);
    const b = randomBytes(32);
    assert.equal(a.length, 32);
    assert.notDeepEqual(a, b);
  });
});
