/**
 * Protocol-level tests.
 *
 * These are the numbers the pitch rests on, so they are asserted rather than
 * described: key/signature sizes, transaction budgets, account layout offsets,
 * and the canonical message encoding.
 */

import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_HEADER_LEN,
  LEGACY_TX_LIMIT,
  PROGRAM_ID,
  V1_TX_LIMIT,
  encodeAccount,
  encodeRecoverIx,
  encodeRegisterIx,
  footprint,
  pqKeyHash,
  recoverMessage,
  registerMessage,
  rentExemptLamports,
  slotSize,
  transactionSize,
} from '../src/lib/protocol';
import { SCHEMES, pqKeygen, pqSign, pqVerify } from '../src/lib/schemes';
import { base58Decode, base58Encode, bytesToHex, hexToBytes, utf8 } from '../src/lib/bytes';
import { authorityFromMnemonic, ed25519Sign, ed25519Verify, generateMnemonic } from '../src/lib/wallet';

describe('encoding', () => {
  it('round-trips base58', () => {
    for (let i = 0; i < 40; i++) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      expect(bytesToHex(base58Decode(base58Encode(bytes)))).toBe(bytesToHex(bytes));
    }
  });

  it('preserves leading zeros in base58', () => {
    const bytes = new Uint8Array([0, 0, 1, 2, 3]);
    const encoded = base58Encode(bytes);
    expect(encoded.startsWith('11')).toBe(true);
    expect(bytesToHex(base58Decode(encoded))).toBe(bytesToHex(bytes));
  });

  it('keeps the program id a valid 32-byte key', () => {
    expect(base58Decode(PROGRAM_ID).length).toBe(32);
  });
});

describe('wallet derivation', () => {
  it('derives a 32-byte authority at the Solana default path', () => {
    const phrase = generateMnemonic(12);
    const authority = authorityFromMnemonic(phrase);
    expect(authority.address).toHaveLength(44);
    expect(base58Decode(authority.address).length).toBe(32);
    expect(authority.secretSeed.length).toBe(32);
  });

  it('is deterministic and stable across calls', () => {
    const phrase =
      'legal winner thank year wave sausage worth useful legal winner thank yellow';
    expect(authorityFromMnemonic(phrase).address).toBe(
      authorityFromMnemonic(phrase).address,
    );
  });

  it('rejects an invalid phrase', () => {
    expect(() => authorityFromMnemonic('not a real seed phrase at all')).toThrow();
  });
});

describe('post-quantum primitives', () => {
  for (const id of Object.keys(SCHEMES) as (keyof typeof SCHEMES)[]) {
    it(`${id}: key and signature sizes match the published figures`, async () => {
      const spec = SCHEMES[id];
      const { publicKey, secretKey } = await pqKeygen(id);
      expect(publicKey.length).toBe(spec.publicKeyLen);
      expect(secretKey.length).toBeGreaterThan(0);

      const message = utf8('lifeline/v1/register-slot\nauthority=test');
      const { signature } = await pqSign(id, message, secretKey);
      expect(signature.length).toBeLessThanOrEqual(spec.signatureLen);

      expect(pqVerify(id, signature, message, publicKey).valid).toBe(true);

      // A single flipped bit must fail.
      const tampered = new Uint8Array(message);
      tampered[0] ^= 0x01;
      expect(pqVerify(id, signature, tampered, publicKey).valid).toBe(false);

      const badSig = new Uint8Array(signature);
      badSig[badSig.length - 1] ^= 0x01;
      expect(pqVerify(id, badSig, message, publicKey).valid).toBe(false);
    });
  }
});

describe('canonical messages', () => {
  const publicKey = new Uint8Array(897).fill(7);

  it('binds cluster, program and key commitment', () => {
    const message = registerMessage({
      authority: 'AZ4XpXxem1TMR7t2yYmNVqcjcARk1vNyL1zNkVTMA7N5',
      scheme: 'falcon-512',
      publicKey,
      nonce: 'aabb',
      issuedAt: 1000,
      expiresAt: 1600,
    });
    expect(message.split('\n')[0]).toBe('lifeline/v1/register-slot');
    expect(message).toContain(`program=${PROGRAM_ID}`);
    expect(message).toContain('cluster=devnet');
    expect(message).toContain(`pq_key=${pqKeyHash(publicKey)}`);
    expect(message).toContain('nonce=aabb');
  });

  it('separates the register and recover domains', () => {
    const register = registerMessage({
      authority: 'A',
      scheme: 'ml-dsa-44',
      publicKey,
      nonce: '00',
      issuedAt: 1,
      expiresAt: 2,
    });
    const recover = recoverMessage({
      authority: 'A',
      newAuthority: 'B',
      scheme: 'ml-dsa-44',
      slotIndex: 0,
      nonce: '00',
      issuedAt: 1,
      expiresAt: 2,
      reason: 'drill',
    });
    expect(register.split('\n')[0]).not.toBe(recover.split('\n')[0]);
  });

  it('changes when any signed field changes', () => {
    const base = {
      authority: 'A',
      scheme: 'falcon-512' as const,
      publicKey,
      nonce: '00',
      issuedAt: 1,
      expiresAt: 2,
    };
    const a = registerMessage(base);
    expect(registerMessage({ ...base, nonce: '01' })).not.toBe(a);
    expect(registerMessage({ ...base, expiresAt: 3 })).not.toBe(a);
    expect(registerMessage({ ...base, authority: 'B' })).not.toBe(a);
  });
});

describe('wire format', () => {
  const falconPk = new Uint8Array(897);
  const falconSig = new Uint8Array(666);

  it('encodes RegisterSlot with the documented field order', () => {
    const ix = encodeRegisterIx({
      scheme: 'falcon-512',
      publicKey: falconPk,
      signature: falconSig,
      nonce: '00112233445566778899aabbccddeeff',
      issuedAt: 1700000000,
      expiresAt: 1700000600,
    });
    expect(ix[0]).toBe(1); // version
    expect(ix[1]).toBe(0); // RegisterSlot
    expect(ix[2]).toBe(1); // scheme code for falcon-512
    expect(ix[3] | (ix[4] << 8)).toBe(897); // u16 little-endian pk length
    expect(ix.length).toBe(39 + 897 + 666);
  });

  it('encodes RecoverAuthority 32 bytes larger at the tail', () => {
    const ix = encodeRecoverIx({
      scheme: 'ml-dsa-44',
      slotIndex: 1,
      signature: new Uint8Array(2420),
      nonce: '00112233445566778899aabbccddeeff',
      issuedAt: 1700000000,
      expiresAt: 1700000600,
      newAuthority: new Uint8Array(32).fill(9),
    });
    expect(ix[1]).toBe(1);
    expect(ix[2]).toBe(2);
    expect(ix[3]).toBe(1);
    expect(ix.length).toBe(70 + 2420);
    expect(bytesToHex(ix.subarray(ix.length - 32))).toBe('09'.repeat(32));
  });
});

describe('transaction budgets', () => {
  it('computes real serialized sizes against both ceilings', () => {
    const falcon = footprint(39 + 897 + 666);
    expect(falcon.instructionData).toBe(1602);
    expect(falcon.transaction).toBe(transactionSize(1602));
    expect(falcon.verdict).toBe('v1-only');
    expect(falcon.transaction).toBeLessThan(V1_TX_LIMIT);
    expect(falcon.transaction).toBeGreaterThan(LEGACY_TX_LIMIT);

    const mldsa = footprint(39 + 1312 + 2420);
    expect(mldsa.verdict).toBe('v1-only');
    expect(mldsa.transaction).toBeLessThan(V1_TX_LIMIT);
    expect(mldsa.headroom).toBeLessThan(200); // it only just fits

    const slh = footprint(39 + 32 + 7856);
    expect(slh.verdict).toBe('oversize');
    expect(slh.overflow).toBeGreaterThan(0);
    expect(slh.chunks).toBeGreaterThanOrEqual(2);
  });

  it('uses the compact-u16 length prefix at the 128-byte boundary', () => {
    expect(transactionSize(100) - transactionSize(99)).toBe(1);
    // crossing 0x80 adds a byte to the length prefix as well as the payload
    expect(transactionSize(128) - transactionSize(127)).toBe(2);
  });

  it('charges rent on the real account size', () => {
    expect(rentExemptLamports(0)).toBe(128 * 6960);
    expect(slotSize(897)).toBe(973);
  });
});

describe('account layout', () => {
  it('lays out header and slots at fixed offsets', () => {
    const authority = base58Decode(
      authorityFromMnemonic(generateMnemonic(12)).address,
    );
    const pk = new Uint8Array(897).fill(3);
    const bytes = encodeAccount({
      version: 1,
      bump: 255,
      authority,
      rotated: false,
      slots: [
        { scheme: 'falcon-512', status: 'active', publicKey: pk, registeredAt: 1700000000, lastUsedAt: 0 },
      ],
    });
    expect(bytes[0]).toBe(1);
    expect(bytes[1]).toBe(255);
    expect(bytes[2]).toBe(1);
    expect(bytes[3]).toBe(0);
    expect(bytes.length).toBe(ACCOUNT_HEADER_LEN + slotSize(897));
    // authority occupies 4..36
    expect(bytesToHex(bytes.subarray(4, 36))).toBe(bytesToHex(authority));
    // first slot starts at 36 with scheme code then status code
    expect(bytes[ACCOUNT_HEADER_LEN]).toBe(1);
    expect(bytes[ACCOUNT_HEADER_LEN + 1]).toBe(0);
    // the 32-byte key commitment follows pk_len(2) + pk
    expect(bytes.length).toBeGreaterThan(ACCOUNT_HEADER_LEN + 897);
  });

  it('sets the rotated flag when the authority moved', () => {
    const bytes = encodeAccount({
      version: 1,
      bump: 255,
      authority: new Uint8Array(32),
      rotated: true,
      slots: [],
    });
    expect(bytes[3]).toBe(1);
  });
});

describe('ed25519 authority signatures', () => {
  it('signs and verifies the canonical bytes', () => {
    const authority = authorityFromMnemonic(generateMnemonic(12));
    const message = 'lifeline/v1/register-slot\nnonce=00';
    const signature = ed25519Sign(authority.secretSeed, message);
    expect(signature.length).toBe(64);
    expect(ed25519Verify(signature, message, authority.publicKey)).toBe(true);
    expect(ed25519Verify(signature, `${message}!`, authority.publicKey)).toBe(false);
    expect(hexToBytes(bytesToHex(authority.publicKey)).length).toBe(32);
  });
});
