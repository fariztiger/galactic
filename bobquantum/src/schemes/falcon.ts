import { falcon512, falcon1024 } from '@noble/post-quantum/falcon.js';
import { getScheme } from './specs.js';
import { DEFAULT_DOMAIN, type PqProvider, type SchemeSpec } from './types.js';
import { seedCheck } from './seed.js';

const IMPLEMENTATIONS = {
  'falcon-512': falcon512,
  'falcon-1024': falcon1024,
} as const;

/**
 * Falcon has no context parameter in the specification, and noble rejects the
 * option outright. To keep one uniform signing contract across schemes, the
 * domain tag is length-prefixed onto the message:
 *
 *   framed = u32le(len(domain)) || domain || message
 *
 * A verifier in any language must reproduce this framing exactly. It is a
 * BobQuantum convention, not part of FN-DSA.
 */
export function frameWithDomain(domain: Uint8Array, message: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + domain.length + message.length);
  new DataView(out.buffer).setUint32(0, domain.length, true);
  out.set(domain, 4);
  out.set(message, 4 + domain.length);
  return out;
}

export function buildFalconProvider(spec: SchemeSpec, domain: string): PqProvider {
  const impl = IMPLEMENTATIONS[spec.id as keyof typeof IMPLEMENTATIONS];
  if (!impl) throw new TypeError(`not a Falcon scheme: ${spec.id}`);

  const tag = new Uint8Array(new TextEncoder().encode(domain));

  return Object.freeze({
    algorithm: spec.id,
    execution: 'client-side' as const,
    spec,
    domain: tag,
    keygen: (seed?: Uint8Array) =>
      seed === undefined ? impl.keygen() : impl.keygen(seedCheck(spec, seed)),
    sign: (message: Uint8Array, secretKey: Uint8Array) =>
      impl.sign(frameWithDomain(tag, message), secretKey),
    verify: (signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array) => {
      try {
        return impl.verify(signature, frameWithDomain(tag, message), publicKey);
      } catch {
        return false;
      }
    },
  });
}

export function createFalconProvider(
  scheme: 'falcon-512' | 'falcon-1024' = 'falcon-512',
  domain: string = DEFAULT_DOMAIN,
): PqProvider {
  return buildFalconProvider(getScheme(scheme), domain);
}
