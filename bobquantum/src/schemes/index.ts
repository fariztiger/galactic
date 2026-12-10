/**
 * Scheme registry.
 *
 * One flat namespace so a wallet can let the user pick a scheme and still call
 * the same three methods. Nothing here implements a primitive: each provider
 * adapts a maintained implementation, and the only BobQuantum-specific logic is
 * domain separation (see ./types.ts).
 */

import { buildFalconProvider } from './falcon.js';
import { algorithmForMlDsaId, buildMlDsaProvider, createMlDsaProvider } from './ml-dsa.js';
import { buildSlhDsaProvider } from './slh-dsa.js';
import { getScheme, isSchemeId, listSchemes, SCHEME_IDS, SPECS } from './specs.js';
import { DEFAULT_DOMAIN, type PqProvider, type SchemeId, type SchemeSpec } from './types.js';

export type {
  DomainSeparation,
  PqKeyPair,
  PqProvider,
  SchemeId,
  SchemeSpec,
} from './types.js';
export { DEFAULT_DOMAIN, MAX_STANDARD_CONTEXT_BYTES } from './types.js';
export { SPECS, SCHEME_IDS, getScheme, isSchemeId, listSchemes } from './specs.js';
export { createMlDsaProvider, type MlDsaAlgorithm } from './ml-dsa.js';
export { createFalconProvider, frameWithDomain } from './falcon.js';
export { createSlhDsaProvider } from './slh-dsa.js';
export { algorithmForMlDsaId };

/** Create a provider for any supported scheme. */
export function createProvider(
  id: SchemeId,
  domain: string = DEFAULT_DOMAIN,
): PqProvider {
  const spec = getScheme(id);
  if (spec.id.startsWith('ml-dsa')) {
    if (!algorithmForMlDsaId(spec.id)) throw new TypeError(`unsupported: ${spec.id}`);
    return buildMlDsaProvider(spec, domain);
  }
  if (spec.id.startsWith('falcon')) return buildFalconProvider(spec, domain);
  return buildSlhDsaProvider(spec, domain);
}

/**
 * Schemes that do not share a hardness assumption with `id`.
 *
 * This is the diversification question that actually matters: Falcon and
 * ML-DSA are both lattices, so a lattice break takes both. Pair a lattice
 * scheme with SLH-DSA or you have one guess, not two.
 */
export function independentSchemes(id: SchemeId): SchemeSpec[] {
  const family = getScheme(id).family;
  return listSchemes().filter((spec) => spec.family !== family);
}

/** Scheme specification by id, with a validation error for unknown values. */
export const schemeSpec = getScheme;
