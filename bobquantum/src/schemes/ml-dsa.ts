import { ml_dsa44, ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { getScheme } from './specs.js';
import {
  DEFAULT_DOMAIN,
  MAX_STANDARD_CONTEXT_BYTES,
  type PqProvider,
  type SchemeSpec,
} from './types.js';
import { seedCheck } from './seed.js';

export type MlDsaAlgorithm = 'ML-DSA-44' | 'ML-DSA-65' | 'ML-DSA-87';

const IMPLEMENTATIONS = {
  'ML-DSA-44': { impl: ml_dsa44, id: 'ml-dsa-44' },
  'ML-DSA-65': { impl: ml_dsa65, id: 'ml-dsa-65' },
  'ML-DSA-87': { impl: ml_dsa87, id: 'ml-dsa-87' },
} as const;

export function algorithmForMlDsaId(id: string): MlDsaAlgorithm | undefined {
  return (Object.keys(IMPLEMENTATIONS) as MlDsaAlgorithm[]).find(
    (name) => IMPLEMENTATIONS[name].id === id,
  );
}

/**
 * Build a provider bound to one FIPS 204 context string.
 *
 * The context is folded into the signature by the algorithm, so it never
 * appears on the wire. Two providers with different domains produce mutually
 * incompatible signatures — which is the point.
 */
export function buildMlDsaProvider(spec: SchemeSpec, domain: string): PqProvider {
  const algorithm = algorithmForMlDsaId(spec.id);
  if (!algorithm) throw new TypeError(`not an ML-DSA scheme: ${spec.id}`);

  const context = new Uint8Array(new TextEncoder().encode(domain));
  if (context.length > MAX_STANDARD_CONTEXT_BYTES) {
    throw new TypeError(
      `ML-DSA context must be at most ${MAX_STANDARD_CONTEXT_BYTES} bytes (FIPS 204), got ${context.length}`,
    );
  }
  const scheme = IMPLEMENTATIONS[algorithm].impl;

  return Object.freeze({
    algorithm: spec.id,
    execution: 'client-side' as const,
    spec,
    domain: context,
    keygen: (seed?: Uint8Array) =>
      seed === undefined ? scheme.keygen() : scheme.keygen(seedCheck(spec, seed)),
    sign: (message: Uint8Array, secretKey: Uint8Array) =>
      scheme.sign(message, secretKey, { context }),
    verify: (signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array) => {
      try {
        return scheme.verify(signature, message, publicKey, { context });
      } catch {
        return false;
      }
    },
  });
}

/**
 * Create an ML-DSA provider by human-facing algorithm name.
 * Signature-compatible with 0.1.0-alpha.1.
 */
export function createMlDsaProvider(
  algorithm: MlDsaAlgorithm = 'ML-DSA-65',
  domain: string = DEFAULT_DOMAIN,
): PqProvider {
  if (!Object.hasOwn(IMPLEMENTATIONS, algorithm)) {
    throw new TypeError(`Unsupported ML-DSA algorithm: ${String(algorithm)}`);
  }
  return buildMlDsaProvider(getScheme(IMPLEMENTATIONS[algorithm].id), domain);
}
