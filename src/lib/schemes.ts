/**
 * Post-quantum signature scheme registry.
 *
 * The three schemes here are exactly the ones named in the Solana Foundation's
 * post-quantum plan (December 2026) for the forthcoming recovery-key program:
 *
 *   Falcon-512    (FN-DSA)         lattice   897 B pk / <=666 B sig
 *   ML-DSA-44     (Dilithium2)     lattice  1312 B pk / 2420 B sig
 *   SLH-DSA-128s  (FIPS 205)       hash       32 B pk / 7856 B sig
 *
 * Signatures are produced by audited-by-composition primitives from
 * @noble/post-quantum, which implements the NIST final standards (FIPS 204 /
 * FIPS 205) and the to-be-standardised FN-DSA. Nothing here is home-rolled.
 */

import { falcon512 } from '@noble/post-quantum/falcon.js';
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';

export type PqSchemeId = 'falcon-512' | 'ml-dsa-44' | 'slh-dsa-128s';
export type SignSchemeId = PqSchemeId | 'ed25519';

/** A scheme's standing in the network's accepted-signature-scheme list. */
export type SchemeHealth = 'healthy' | 'deprecated' | 'broken';

export interface SchemeImpl {
  keygen: () => { publicKey: Uint8Array; secretKey: Uint8Array };
  sign: (msg: Uint8Array, secretKey: Uint8Array) => Uint8Array;
  verify: (sig: Uint8Array, msg: Uint8Array, publicKey: Uint8Array) => boolean;
}

export interface SchemeSpec {
  id: PqSchemeId;
  /** Human name + standard it implements. */
  name: string;
  shortName: string;
  nist: string;
  family: 'lattice' | 'hash-based';
  /** "module-LWE" / "NTRU lattice" / "SHA-2 merkle" — the hardness assumption. */
  assumption: string;
  publicKeyLen: number;
  /** Fixed length, or max length for variable-length schemes. */
  signatureLen: number;
  variableSignature: boolean;
  /** One-line honest characterisation for the UI. */
  blurb: string;
  /** Where this scheme could fail, in plain language. */
  risk: string;
  impl: SchemeImpl;
}

export const SCHEMES: Record<PqSchemeId, SchemeSpec> = {
  'falcon-512': {
    id: 'falcon-512',
    name: 'Falcon-512',
    shortName: 'Falcon',
    nist: 'FN-DSA (draft, NIST round 3 finalist)',
    family: 'lattice',
    assumption: 'NTRU lattices over cyclotomic rings',
    publicKeyLen: 897,
    signatureLen: 666,
    variableSignature: true,
    blurb: 'Smallest signatures of the three — the only scheme that keeps a recovery transaction under 2 KB.',
    risk: 'Floating-point/FFT-based signing is notoriously hard to implement in constant time; the reference implementation is the highest-risk code path here.',
    impl: falcon512 as SchemeImpl,
  },
  'ml-dsa-44': {
    id: 'ml-dsa-44',
    name: 'ML-DSA-44',
    shortName: 'ML-DSA',
    nist: 'FIPS 204 (ML-DSA, security category 2)',
    family: 'lattice',
    assumption: 'Module-LWE + Module-SIS',
    publicKeyLen: 1312,
    signatureLen: 2420,
    variableSignature: false,
    blurb: 'The NIST-standard default. Fixed-size, easy to implement in constant time, no floating point.',
    risk: 'Lattice schemes share a common mathematical family: a break in lattice cryptanalysis would hit Falcon and ML-DSA together. Do not treat them as independent backup.',
    impl: ml_dsa44 as SchemeImpl,
  },
  'slh-dsa-128s': {
    id: 'slh-dsa-128s',
    name: 'SLH-DSA-128s',
    shortName: 'SLH-DSA',
    nist: 'FIPS 205 (SLH-DSA, SHA-2 small signatures)',
    family: 'hash-based',
    assumption: 'Only the security of SHA-256',
    publicKeyLen: 32,
    signatureLen: 7856,
    variableSignature: false,
    blurb: '32-byte keys, and the only scheme here whose security rests on nothing but a hash function. The insurance policy.',
    risk: 'Signatures are 7,856 bytes — larger than a transaction-v1 payload. Registration has to be chunked across transactions.',
    impl: slh_dsa_sha2_128s as SchemeImpl,
  },
};

export const PQ_SCHEME_IDS: PqSchemeId[] = ['falcon-512', 'ml-dsa-44', 'slh-dsa-128s'];

/** Scheme code used in the on-chain wire format. Stable, never renumbered. */
export const SCHEME_CODE: Record<SignSchemeId, number> = {
  ed25519: 0,
  'falcon-512': 1,
  'ml-dsa-44': 2,
  'slh-dsa-128s': 3,
};

export const CODE_TO_SCHEME: Record<number, SignSchemeId> = {
  0: 'ed25519',
  1: 'falcon-512',
  2: 'ml-dsa-44',
  3: 'slh-dsa-128s',
};

export function isPqScheme(id: string): id is PqSchemeId {
  return (PQ_SCHEME_IDS as string[]).includes(id);
}

/** Assumption families covered by a set of schemes, for the redundancy score. */
export function assumptionFamilies(ids: PqSchemeId[]): string[] {
  const families = new Set<string>();
  for (const id of ids) {
    // Lattice schemes are one assumption; hash-based schemes are another.
    families.add(SCHEMES[id].family === 'lattice' ? 'lattice' : 'hash');
  }
  return [...families];
}

export interface SignResult {
  signature: Uint8Array;
  ms: number;
}

export interface VerifyResult {
  valid: boolean;
  ms: number;
  error?: string;
}

export async function pqKeygen(id: PqSchemeId): Promise<{
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  ms: number;
}> {
  const started = performance.now();
  // Yield to the event loop first so the UI can paint a "generating" state.
  await new Promise((r) => setTimeout(r, 0));
  const keys = SCHEMES[id].impl.keygen();
  return { ...keys, ms: performance.now() - started };
}

export async function pqSign(
  id: PqSchemeId,
  msg: Uint8Array,
  secretKey: Uint8Array,
): Promise<SignResult> {
  await new Promise((r) => setTimeout(r, 0));
  const started = performance.now();
  const signature = SCHEMES[id].impl.sign(msg, secretKey);
  return { signature, ms: performance.now() - started };
}

export function pqVerify(
  id: PqSchemeId,
  sig: Uint8Array,
  msg: Uint8Array,
  publicKey: Uint8Array,
): VerifyResult {
  const started = performance.now();
  try {
    const valid = SCHEMES[id].impl.verify(sig, msg, publicKey);
    return { valid, ms: performance.now() - started };
  } catch (error) {
    return {
      valid: false,
      ms: performance.now() - started,
      error: error instanceof Error ? error.message : 'verification threw',
    };
  }
}
