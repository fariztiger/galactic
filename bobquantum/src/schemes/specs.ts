import type { SchemeId, SchemeSpec } from './types.js';

/**
 * Scheme metadata.
 *
 * Sizes are the published figures and are asserted by the test suite against a
 * freshly generated keypair, so this table cannot drift from reality without a
 * test failing.
 */
export const SPECS: Record<SchemeId, SchemeSpec> = {
  'falcon-512': {
    id: 'falcon-512',
    seedLen: 48,
    name: 'Falcon-512',
    shortName: 'Falcon',
    standard: 'FN-DSA (NIST additional signature scheme; not yet final)',
    family: 'lattice',
    assumption: 'NTRU lattices over cyclotomic rings',
    publicKeyLen: 897,
    signatureLen: 666,
    variableSignature: true,
    domainSeparation: 'length-prefixed-framing',
    blurb:
      'Smallest signatures of the lattice schemes — the only one that keeps a recovery transaction inside the legacy 1,232-byte limit.',
    risk:
      'FFT/floating-point signing is hard to implement in constant time; the reference implementation is the highest-risk code path in this toolkit.',
  },
  'falcon-1024': {
    id: 'falcon-1024',
    seedLen: 48,
    name: 'Falcon-1024',
    shortName: 'Falcon-1024',
    standard: 'FN-DSA (NIST additional signature scheme; not yet final)',
    family: 'lattice',
    assumption: 'NTRU lattices over cyclotomic rings',
    publicKeyLen: 1793,
    signatureLen: 1280,
    variableSignature: true,
    domainSeparation: 'length-prefixed-framing',
    blurb: 'Falcon at the higher security level; bigger keys and signatures, same caveats.',
    risk: 'Same floating-point/implementation risk as Falcon-512, with larger payloads.',
  },
  'ml-dsa-44': {
    id: 'ml-dsa-44',
    seedLen: 32,
    name: 'ML-DSA-44',
    shortName: 'ML-DSA-44',
    standard: 'FIPS 204 (security category 2)',
    family: 'lattice',
    assumption: 'Module-LWE + Module-SIS',
    publicKeyLen: 1312,
    signatureLen: 2420,
    variableSignature: false,
    domainSeparation: 'fips204-context',
    blurb:
      'The NIST-standard default. Fixed size, constant-time friendly, no floating point. Registration clears transaction v1 by ~122 bytes.',
    risk:
      'Shares the lattice assumption with Falcon: do not count ML-DSA and Falcon as independent backup.',
  },
  'ml-dsa-65': {
    id: 'ml-dsa-65',
    seedLen: 32,
    name: 'ML-DSA-65',
    shortName: 'ML-DSA-65',
    standard: 'FIPS 204 (security category 3)',
    family: 'lattice',
    assumption: 'Module-LWE + Module-SIS',
    publicKeyLen: 1952,
    signatureLen: 3309,
    variableSignature: false,
    domainSeparation: 'fips204-context',
    blurb: 'Middle ML-DSA parameter set. A registration transaction is roughly 3.6 KB of data.',
    risk: 'Lattice assumption, shared with Falcon and the other ML-DSA sets.',
  },
  'ml-dsa-87': {
    id: 'ml-dsa-87',
    seedLen: 32,
    name: 'ML-DSA-87',
    shortName: 'ML-DSA-87',
    standard: 'FIPS 204 (security category 5)',
    family: 'lattice',
    assumption: 'Module-LWE + Module-SIS',
    publicKeyLen: 2592,
    signatureLen: 4627,
    variableSignature: false,
    domainSeparation: 'fips204-context',
    blurb: 'Highest ML-DSA level. A single registration no longer fits a 4,096-byte transaction.',
    risk: 'Lattice assumption; payload size forces chunking under transaction v1.',
  },
  'slh-dsa-sha2-128s': {
    id: 'slh-dsa-sha2-128s',
    seedLen: 48,
    name: 'SLH-DSA-SHA2-128s',
    shortName: 'SLH-DSA-s',
    standard: 'FIPS 205 (SLH-DSA, small signatures)',
    family: 'hash-based',
    assumption: 'Only the security of SHA-256',
    publicKeyLen: 32,
    signatureLen: 7856,
    variableSignature: false,
    domainSeparation: 'fips205-context',
    blurb:
      '32-byte keys, and the only scheme whose security rests on nothing but a hash function. The insurance policy against a lattice break.',
    risk:
      '7,856-byte signatures exceed a 4,096-byte transaction-v1 payload, so registration has to be chunked.',
  },
  'slh-dsa-sha2-128f': {
    id: 'slh-dsa-sha2-128f',
    seedLen: 48,
    name: 'SLH-DSA-SHA2-128f',
    shortName: 'SLH-DSA-f',
    standard: 'FIPS 205 (SLH-DSA, fast signing)',
    family: 'hash-based',
    assumption: 'Only the security of SHA-256',
    publicKeyLen: 32,
    signatureLen: 17088,
    variableSignature: false,
    domainSeparation: 'fips205-context',
    blurb: 'Fast-signing hash-based variant: cheap to sign, but a 17 KB signature.',
    risk: 'Signature size makes single-transaction registration impossible; keep for offline signing.',
  },
};

export const SCHEME_IDS: SchemeId[] = Object.keys(SPECS) as SchemeId[];

export function getScheme(id: SchemeId): SchemeSpec {
  const spec = SPECS[id];
  if (!spec) throw new TypeError(`unknown scheme: ${String(id)}`);
  return spec;
}

export function isSchemeId(value: unknown): value is SchemeId {
  return typeof value === 'string' && Object.hasOwn(SPECS, value);
}

export function listSchemes(): SchemeSpec[] {
  return SCHEME_IDS.map((id) => SPECS[id]);
}
