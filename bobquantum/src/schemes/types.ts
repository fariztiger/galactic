/**
 * Shared types for the post-quantum scheme layer.
 */

export type SchemeId =
  | 'falcon-512'
  | 'falcon-1024'
  | 'ml-dsa-44'
  | 'ml-dsa-65'
  | 'ml-dsa-87'
  | 'slh-dsa-sha2-128s'
  | 'slh-dsa-sha2-128f';

/**
 * How a scheme separates one application's signatures from another's.
 *
 * ML-DSA and SLH-DSA have a standard context parameter (FIPS 204 §5.2,
 * FIPS 205 §9.2) which is bound into the signature and is NOT transmitted.
 * Falcon (FN-DSA) has no context parameter at all, so BobQuantum prefixes a
 * length-delimited domain tag to the message instead. That framing is part of
 * this toolkit, not of the standard: a verifier built with another library has
 * to reproduce it exactly.
 */
export type DomainSeparation = 'fips204-context' | 'fips205-context' | 'length-prefixed-framing';

export interface SchemeSpec {
  readonly id: SchemeId;
  readonly name: string;
  readonly shortName: string;
  /** The standard that actually specifies this parameter set. */
  readonly standard: string;
  readonly family: 'lattice' | 'hash-based';
  /** The hardness assumption, stated so that diversification is checkable. */
  readonly assumption: string;
  readonly publicKeyLen: number;
  /** Seed length accepted by `keygen(seed)`, in bytes — the FIPS 204 ξ size. */
  readonly seedLen: number;
  /** Maximum signature size: Falcon is variable-length, everything else is fixed. */
  readonly signatureLen: number;
  readonly variableSignature: boolean;
  readonly domainSeparation: DomainSeparation;
  readonly blurb: string;
  readonly risk: string;
}

export interface PqKeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

/**
 * A provider is a thin, frozen adapter over a maintained implementation.
 * No cryptographic primitive is implemented in this package.
 */
export interface PqProvider {
  readonly algorithm: SchemeId;
  readonly execution: 'client-side';
  readonly spec: SchemeSpec;
  /** The domain tag bound into every signature this provider makes. */
  readonly domain: Uint8Array;
  /**
   * Generate a key pair. Pass a seed of `spec.seedLen` bytes for a reproducible
   * key — the same seed always yields the same key, which is what makes
   * HKDF-derived recovery keys auditable.
   */
  keygen(seed?: Uint8Array): PqKeyPair;
  sign(message: Uint8Array, secretKey: Uint8Array): Uint8Array;
  verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean;
}

/**
 * Default domain tag. Kept identical to 0.1.0-alpha.1 so that signatures made
 * by the earlier alpha still verify — signatures are only compatible within one
 * domain tag, so changing it is a breaking change.
 */
export const DEFAULT_DOMAIN = 'BobQuantum:client-signature:v1';

/** FIPS 204 and FIPS 205 both cap the context string at 255 bytes. */
export const MAX_STANDARD_CONTEXT_BYTES = 255;
