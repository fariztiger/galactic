import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACCOUNT_HEADER_LEN,
  IX,
  LEGACY_TX_LIMIT,
  PROTOCOL_VERSION,
  PROGRAM_ID,
  RENT_LAMPORTS_PER_BYTE_2Y,
  SCHEME_CODES,
  V1_TX_LIMIT,
  accountSize,
  decodeAccount,
  decodeRecoverInstruction,
  decodeRegisterInstruction,
  encodeAccount,
  encodeRecoverInstruction,
  encodeRegisterInstruction,
  footprintFor,
  pqKeyHash,
  programIdBytes,
  recoverInstructionSize,
  registerInstructionSize,
  rentExemptLamports,
  slotSize,
  transactionFootprint,
  transactionSize,
} from '../dist/index.js';
import { makeAuthority } from './helpers.mjs';

const nonce = '00112233445566778899aabbccddeeff';
const publicKey = new Uint8Array(897).fill(3);
const signature = new Uint8Array(656).fill(9);

describe('program identity', () => {
  it('has a deterministic placeholder program id', () => {
    assert.equal(PROGRAM_ID, 'DuGc4wLZUHdbtrXt7wPHPsfDxrVhWdQsXLmHqvxeXwgy');
    assert.equal(programIdBytes().length, 32);
  });
});

describe('RegisterSlot instruction', () => {
  it('encodes to the documented length and round-trips', () => {
    const instruction = { scheme: 'falcon-512', publicKey, signature, nonce, issuedAt: 1, expiresAt: 2 };
    const encoded = encodeRegisterInstruction(instruction);
    assert.equal(encoded.length, 39 + publicKey.length + signature.length);
    // The budget uses the maximum signature size; Falcon signatures are variable.
    assert.ok(encoded.length <= registerInstructionSize('falcon-512'));
    assert.equal(encoded[0], PROTOCOL_VERSION);
    assert.equal(encoded[1], IX.RegisterSlot);
    assert.equal(encoded[2], SCHEME_CODES['falcon-512']);

    const decoded = decodeRegisterInstruction(encoded);
    assert.equal(decoded.scheme, 'falcon-512');
    assert.deepEqual(decoded.publicKey, publicKey);
    assert.deepEqual(decoded.signature, signature);
    assert.equal(decoded.nonce, nonce);
    assert.equal(decoded.issuedAt, 1);
    assert.equal(decoded.expiresAt, 2);
  });

  it('refuses Ed25519 as a recovery scheme', () => {
    assert.throws(
      () => encodeRegisterInstruction({ scheme: 'ed25519', publicKey, signature, nonce, issuedAt: 1, expiresAt: 2 }),
      /not a post-quantum scheme/,
    );
  });

  it('refuses a nonce that is not 16 bytes of hex', () => {
    assert.throws(
      () => encodeRegisterInstruction({ scheme: 'falcon-512', publicKey, signature, nonce: 'abcd', issuedAt: 1, expiresAt: 2 }),
      TypeError,
    );
  });

  it('rejects trailing bytes rather than ignoring them', () => {
    const encoded = encodeRegisterInstruction({ scheme: 'falcon-512', publicKey, signature, nonce, issuedAt: 1, expiresAt: 2 });
    const padded = new Uint8Array(encoded.length + 1);
    padded.set(encoded);
    assert.throws(() => decodeRegisterInstruction(padded), /trailing bytes/);
  });
});

describe('RecoverAuthority instruction', () => {
  it('encodes to the documented length and carries no public key', () => {
    const newAuthority = new Uint8Array(32).fill(1);
    const instruction = { scheme: 'falcon-512', slotIndex: 0, signature, nonce, issuedAt: 5, expiresAt: 6, newAuthority };
    const encoded = encodeRecoverInstruction(instruction);
    assert.equal(encoded.length, 70 + signature.length);
    assert.ok(encoded.length <= recoverInstructionSize('falcon-512'));
    assert.equal(encoded[1], IX.RecoverAuthority);

    const decoded = decodeRecoverInstruction(encoded);
    assert.equal(decoded.slotIndex, 0);
    assert.deepEqual(decoded.newAuthority, newAuthority);
    assert.equal('publicKey' in decoded, false);
  });

  it('requires a 32-byte destination', () => {
    assert.throws(
      () => encodeRecoverInstruction({ scheme: 'falcon-512', slotIndex: 0, signature, nonce, issuedAt: 1, expiresAt: 2, newAuthority: new Uint8Array(31) }),
      TypeError,
    );
  });
});

describe('account layout', () => {
  it('round-trips and recomputes the key commitment', () => {
    const authority = makeAuthority();
    const record = {
      version: 1,
      bump: 254,
      rotated: true,
      authority: authority.publicKey,
      slots: [
        { scheme: 'falcon-512', status: 'active', publicKey, nonce, registeredAt: 11, lastUsedAt: 0 },
        { scheme: 'ml-dsa-44', status: 'used', publicKey: new Uint8Array(1312).fill(5), nonce, registeredAt: 12, lastUsedAt: 13 },
      ],
    };
    const encoded = encodeAccount(record);
    assert.equal(encoded.length, accountSize([897, 1312]));
    assert.equal(encoded.length, ACCOUNT_HEADER_LEN + slotSize(897) + slotSize(1312));

    const decoded = decodeAccount(encoded);
    assert.equal(decoded.rotated, true);
    assert.equal(decoded.bump, 254);
    assert.deepEqual(decoded.authority, authority.publicKey);
    assert.equal(decoded.slots.length, 2);
    assert.equal(decoded.slots[0].scheme, 'falcon-512');
    assert.equal(decoded.slots[1].status, 'used');
    assert.deepEqual(decoded.slots[0].publicKey, publicKey);
  });

  it('rejects an account whose stored commitment does not match its key', () => {
    const authority = makeAuthority();
    const encoded = encodeAccount({
      version: 1,
      bump: 255,
      rotated: false,
      authority: authority.publicKey,
      slots: [{ scheme: 'falcon-512', status: 'active', publicKey, nonce, registeredAt: 1, lastUsedAt: 0 }],
    });
    const tampered = new Uint8Array(encoded);
    // header (36) + code/status (2) + key length (2) + key, then the commitment.
    tampered[ACCOUNT_HEADER_LEN + 4 + publicKey.length] ^= 0xff;
    assert.throws(() => decodeAccount(tampered), /commitment/);
  });

  it('refuses to store an Ed25519 slot', () => {
    const authority = makeAuthority();
    assert.throws(
      () =>
        encodeAccount({
          version: 1,
          bump: 255,
          rotated: false,
          authority: authority.publicKey,
          slots: [{ scheme: 'ed25519', status: 'active', publicKey: authority.publicKey, nonce, registeredAt: 1, lastUsedAt: 0 }],
        }),
      /not a post-quantum slot scheme/,
    );
  });

  it('pins the layout constants the specification quotes', () => {
    assert.equal(ACCOUNT_HEADER_LEN, 36);
    assert.equal(slotSize(897), 76 + 897);
    assert.equal(accountSize([897]), 36 + 973);
  });

  it('charges rent per byte for two years', () => {
    assert.equal(rentExemptLamports(100), (100 + 128) * RENT_LAMPORTS_PER_BYTE_2Y);
  });
});

describe('size budgets', () => {
  it('counts the transaction overhead and the shortvec prefix', () => {
    assert.equal(transactionSize(0), 202);
    assert.equal(transactionSize(100), 302);
    assert.equal(transactionSize(10_000), 201 + 2 + 10_000);
    assert.equal(transactionSize(20_000), 201 + 3 + 20_000);
  });

  it('classifies each scheme against both ceilings', () => {
    assert.equal(footprintFor('falcon-512', 'recover').verdict, 'legacy');
    assert.ok(footprintFor('falcon-512', 'recover').transaction <= LEGACY_TX_LIMIT);
    assert.equal(footprintFor('falcon-512', 'register').verdict, 'v1-only');
    assert.equal(footprintFor('ml-dsa-44', 'register').verdict, 'v1-only');
    assert.equal(footprintFor('ml-dsa-65', 'register').verdict, 'oversize');
    assert.equal(footprintFor('slh-dsa-sha2-128s', 'recover').verdict, 'oversize');
    assert.ok(footprintFor('slh-dsa-sha2-128s', 'recover').transaction > V1_TX_LIMIT);
    assert.ok(footprintFor('slh-dsa-sha2-128s', 'recover').chunks >= 2);
  });

  it('reports overflow and headroom honestly', () => {
    const oversize = transactionFootprint(10_000);
    assert.equal(oversize.overflow, transactionSize(10_000) - V1_TX_LIMIT);
    assert.ok(oversize.overflow > 0);
    const legacy = transactionFootprint(700);
    assert.equal(legacy.headroom, LEGACY_TX_LIMIT - transactionSize(700));
  });

  it('rejects nonsense input', () => {
    assert.throws(() => transactionFootprint(-1), TypeError);
    assert.throws(() => transactionFootprint(1.5), TypeError);
  });
});

describe('key commitment', () => {
  it('is a stable base58 hash of the public key', () => {
    assert.equal(pqKeyHash(publicKey), pqKeyHash(new Uint8Array(publicKey)));
    assert.notEqual(pqKeyHash(publicKey), pqKeyHash(signature));
    assert.throws(() => pqKeyHash(new Uint8Array()), TypeError);
  });
});
