/**
 * Post-quantum signatures — the actual cryptography.
 *
 * Implementations come from @noble/post-quantum (FIPS 204 final, and the
 * to-be-standardised FN-DSA). Nothing here is home-rolled, and the scheme
 * metadata plus the transaction-budget maths live in ./footprint so the UI can
 * use them without pulling a curve library into the browser bundle.
 */

import { createHash } from "node:crypto";
import { falcon512 } from "@noble/post-quantum/falcon.js";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import type { SchemeId, SpendClaim } from "./footprint";

export {
  DOMAINS,
  IMPLEMENTED,
  SCHEMES,
  TX_LIMITS,
  TX_OVERHEAD,
  footprint,
  type Footprint,
  type SchemeId,
  type SchemeSpec,
  type SpendClaim,
} from "./footprint";

type KeyPair = { publicKey: Uint8Array; secretKey: Uint8Array };

interface Implementation {
  keygen: () => KeyPair;
  sign: (message: Uint8Array, secretKey: Uint8Array) => Uint8Array;
  verify: (signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array) => boolean;
}

const IMPLEMENTATIONS: Partial<Record<SchemeId, Implementation>> = {
  "falcon-512": {
    keygen: () => falcon512.keygen(),
    sign: (message, secretKey) => falcon512.sign(message, secretKey),
    verify: (signature, message, publicKey) => falcon512.verify(signature, message, publicKey),
  },
  "ml-dsa-44": {
    keygen: () => ml_dsa44.keygen(),
    sign: (message, secretKey) => ml_dsa44.sign(message, secretKey),
    verify: (signature, message, publicKey) => ml_dsa44.verify(signature, message, publicKey),
  },
};

function implementation(scheme: SchemeId): Implementation {
  const impl = IMPLEMENTATIONS[scheme];
  if (!impl) throw new Error(`${scheme} is not implemented in this build`);
  return impl;
}

export function pqKeypair(scheme: SchemeId): KeyPair {
  return implementation(scheme).keygen();
}

export function pqSign(scheme: SchemeId, message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  return implementation(scheme).sign(message, secretKey);
}

export function pqVerify(scheme: SchemeId, signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  try {
    return implementation(scheme).verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

/**
 * Canonical bytes for an attestation: fixed field order, one separator, no JSON.
 * A signature over a JSON object whose key order drifts cannot be reproduced,
 * and an attestation you cannot reproduce is not evidence.
 */
export function claimBytes(claim: SpendClaim): Uint8Array {
  return new TextEncoder().encode(
    [
      claim.domain,
      claim.cluster,
      claim.wallet,
      claim.recipient,
      String(claim.lamports),
      claim.nonce,
      claim.issuedAt,
    ].join("|"),
  );
}

/**
 * Digest of a claim, for anchoring on-chain.
 *
 * A 32-byte hash is all the registry record carries, and it is enough: the full
 * Falcon signature stays off-chain, and the chain holds a timestamped commitment
 * to exactly those bytes. Change one character of the claim and the anchor no
 * longer matches.
 */
export function claimDigest(claim: SpendClaim): string {
  return createHash("sha256").update(Buffer.from(claimBytes(claim))).digest("hex");
}

/**
 * sha256 of the post-quantum public key, as hex.
 *
 * This is what the registry record stores: a fingerprint of the witness key, not
 * the key itself (a Falcon-512 public key is 897 bytes and would not fit the
 * 128-byte record), and not a verdict on the signature.
 */
export function pqKeyHash(publicKeyBase64: string): string {
  return createHash("sha256").update(Buffer.from(publicKeyBase64, "base64")).digest("hex");
}
