import { slh_dsa_sha2_128f, slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { getScheme } from './specs.js';
import {
  DEFAULT_DOMAIN,
  MAX_STANDARD_CONTEXT_BYTES,
  type PqProvider,
  type SchemeSpec,
} from './types.js';
import { seedCheck } from './seed.js';

const IMPLEMENTATIONS = {
  'slh-dsa-sha2-128s': slh_dsa_sha2_128s,
  'slh-dsa-sha2-128f': slh_dsa_sha2_128f,
} as const;

/** SLH-DSA uses the FIPS 205 context string, same 255-byte cap as ML-DSA. */
export function buildSlhDsaProvider(spec: SchemeSpec, domain: string): PqProvider {
  const impl = IMPLEMENTATIONS[spec.id as keyof typeof IMPLEMENTATIONS];
  if (!impl) throw new TypeError(`not an SLH-DSA scheme: ${spec.id}`);

  const context = new Uint8Array(new TextEncoder().encode(domain));
  if (context.length > MAX_STANDARD_CONTEXT_BYTES) {
    throw new TypeError(
      `SLH-DSA context must be at most ${MAX_STANDARD_CONTEXT_BYTES} bytes (FIPS 205), got ${context.length}`,
    );
  }

  return Object.freeze({
    algorithm: spec.id,
    execution: 'client-side' as const,
    spec,
    domain: context,
    keygen: (seed?: Uint8Array) =>
      seed === undefined ? impl.keygen() : impl.keygen(seedCheck(spec, seed)),
    sign: (message: Uint8Array, secretKey: Uint8Array) =>
      impl.sign(message, secretKey, { context }),
    verify: (signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array) => {
      try {
        return impl.verify(signature, message, publicKey, { context });
      } catch {
        return false;
      }
    },
  });
}

export function createSlhDsaProvider(
  scheme: 'slh-dsa-sha2-128s' | 'slh-dsa-sha2-128f' = 'slh-dsa-sha2-128s',
  domain: string = DEFAULT_DOMAIN,
): PqProvider {
  return buildSlhDsaProvider(getScheme(scheme), domain);
}
