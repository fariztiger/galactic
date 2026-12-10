import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_DOMAIN,
  SCHEME_IDS,
  createProvider,
  frameWithDomain,
  getScheme,
  independentSchemes,
  isSchemeId,
  listSchemes,
} from '../dist/index.js';
import { bytes } from './helpers.mjs';

describe('scheme catalogue', () => {
  it('lists seven parameter sets', () => {
    assert.equal(SCHEME_IDS.length, 7);
    assert.equal(listSchemes().length, 7);
  });

  it('names the standard each set belongs to and never claims FN-DSA is final', () => {
    for (const spec of listSchemes()) {
      assert.ok(spec.standard.length > 0);
      if (spec.id.startsWith('falcon')) assert.match(spec.standard, /not yet final/);
      if (spec.id.startsWith('ml-dsa')) assert.match(spec.standard, /FIPS 204/);
      if (spec.id.startsWith('slh-dsa')) assert.match(spec.standard, /FIPS 205/);
    }
  });

  it('rejects unknown ids', () => {
    assert.ok(!isSchemeId('rsa-2048'));
    assert.ok(!isSchemeId(''));
    assert.ok(isSchemeId('ml-dsa-65'));
    assert.throws(() => getScheme('nope'));
  });

  it('pairs each scheme with schemes from a different hardness family', () => {
    for (const id of SCHEME_IDS) {
      const others = independentSchemes(id);
      assert.ok(others.length > 0);
      for (const other of others) assert.notEqual(other.family, getScheme(id).family);
    }
  });

  it('treats Falcon and ML-DSA as one assumption, not two', () => {
    assert.equal(getScheme('falcon-512').family, 'lattice');
    assert.equal(getScheme('ml-dsa-44').family, 'lattice');
    assert.ok(!independentSchemes('falcon-512').some((spec) => spec.id === 'ml-dsa-44'));
    assert.ok(independentSchemes('falcon-512').every((spec) => spec.family === 'hash-based'));
  });
});

describe('every provider', () => {
  for (const id of SCHEME_IDS) {
    const spec = getScheme(id);

    it(`${id}: sizes match the published figures`, () => {
      const provider = createProvider(id);
      const keys = provider.keygen();
      assert.equal(keys.publicKey.length, spec.publicKeyLen, 'public key length');
      assert.ok(keys.secretKey.length >= 32, 'secret key length');
      const signature = provider.sign(bytes('hello'), keys.secretKey);
      assert.ok(signature.length <= spec.signatureLen, 'signature must fit the budget');
      if (!spec.variableSignature) assert.equal(signature.length, spec.signatureLen);
    });

    it(`${id}: verifies its own signature and rejects tampering`, () => {
      const provider = createProvider(id);
      const keys = provider.keygen();
      const message = bytes('BobQuantum round trip');
      const signature = provider.sign(message, keys.secretKey);
      assert.ok(provider.verify(signature, message, keys.publicKey));
      assert.ok(!provider.verify(signature, bytes('BobQuantum round triP'), keys.publicKey));

      const other = provider.keygen();
      assert.ok(!provider.verify(signature, message, other.publicKey));

      const damaged = new Uint8Array(signature);
      damaged[damaged.length - 1] ^= 0xff;
      assert.ok(!provider.verify(damaged, message, keys.publicKey));
    });

    it(`${id}: deterministic keygen from a seed`, () => {
      const provider = createProvider(id);
      const seed = new Uint8Array(spec.seedLen).fill(7);
      const first = provider.keygen(seed);
      const second = provider.keygen(seed);
      assert.deepEqual(first.publicKey, second.publicKey);
      assert.deepEqual(first.secretKey, second.secretKey);

      const otherSeed = new Uint8Array(spec.seedLen).fill(8);
      assert.notDeepEqual(provider.keygen(otherSeed).publicKey, first.publicKey);
    });

    it(`${id}: refuses a seed of the wrong length`, () => {
      const provider = createProvider(id);
      assert.throws(() => provider.keygen(new Uint8Array(spec.seedLen + 1)), TypeError);
      assert.throws(() => provider.keygen(new Uint8Array(1)), TypeError);
    });
  }
});

describe('domain separation', () => {
  it('binds signatures to the domain tag', () => {
    const provider = createProvider('ml-dsa-44');
    const other = createProvider('ml-dsa-44', 'BobQuantum:other:v1');
    const keys = provider.keygen();
    const message = bytes('same bytes');
    const signature = provider.sign(message, keys.secretKey);

    assert.ok(provider.verify(signature, message, keys.publicKey));
    assert.ok(!other.verify(signature, message, keys.publicKey));
    assert.notDeepEqual(provider.domain, other.domain);
  });

  it('defaults to the alpha.1 domain so old signatures keep verifying', () => {
    assert.equal(DEFAULT_DOMAIN, 'BobQuantum:client-signature:v1');
  });

  it('frames Falcon as u32le(len) ‖ domain ‖ message', () => {
    const framed = frameWithDomain(bytes('dom'), bytes('msg'));
    const view = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
    assert.equal(framed.byteLength, 4 + 3 + 3);
    assert.equal(view.getUint32(0, true), 3);
    assert.equal(new TextDecoder().decode(framed.subarray(4, 7)), 'dom');
    assert.equal(new TextDecoder().decode(framed.subarray(7)), 'msg');
  });

  it('a Falcon signature made under one domain fails under another', () => {
    const a = createProvider('falcon-512', 'BobQuantum:a:v1');
    const b = createProvider('falcon-512', 'BobQuantum:b:v1');
    const keys = a.keygen();
    const signature = a.sign(bytes('message'), keys.secretKey);
    assert.ok(a.verify(signature, bytes('message'), keys.publicKey));
    assert.ok(!b.verify(signature, bytes('message'), keys.publicKey));
  });
});
