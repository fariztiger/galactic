/**
 * Seed validation for `keygen(seed)`.
 *
 * A reproducible key pair is what lets a recovery slot be derived from a mnemonic
 * instead of stored: the wallet recomputes the key on demand, so there is no
 * extra secret to lose. Each scheme fixes its seed length, and accepting a
 * short seed silently would quietly weaken every key derived from it.
 */

import type { SchemeSpec } from './types.js';

export function seedCheck(spec: SchemeSpec, seed: Uint8Array): Uint8Array {
  if (!(seed instanceof Uint8Array)) throw new TypeError('seed must be a Uint8Array');
  if (seed.length !== spec.seedLen) {
    throw new TypeError(
      `${spec.id} expects a ${spec.seedLen}-byte seed for reproducible keygen, got ${seed.length}`,
    );
  }
  return seed;
}
