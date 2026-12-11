/**
 * Scheme metadata and transaction budget math — no cryptography, no node
 * built-ins, so the UI can import this file and compute the same numbers the
 * server does.
 *
 * The numbers come from two places we already maintain: Lifeline's scheme
 * registry (the three schemes named in Solana's December 2026 recovery-key
 * plan) and bobquantum's footprint arithmetic (legacy 1,232 B, v1 4,096 B).
 */

export type SchemeId = "falcon-512" | "ml-dsa-44" | "ml-dsa-65" | "slh-dsa-128s";

export interface SchemeSpec {
  id: SchemeId;
  name: string;
  standard: string;
  family: "lattice" | "hash-based";
  publicKeyBytes: number;
  /** Upper bound: Falcon signatures are variable length. */
  signatureBytes: number;
  secretKeyBytes: number;
  variableSignature: boolean;
  note: string;
}

export const SCHEMES: Record<SchemeId, SchemeSpec> = {
  "falcon-512": {
    id: "falcon-512",
    name: "Falcon-512",
    standard: "FN-DSA (draft)",
    family: "lattice",
    publicKeyBytes: 897,
    signatureBytes: 666,
    secretKeyBytes: 1281,
    variableSignature: true,
    note: "The smallest post-quantum signature that is still considered safe, and the only one that fits a legacy transaction.",
  },
  "ml-dsa-44": {
    id: "ml-dsa-44",
    name: "ML-DSA-44",
    standard: "FIPS 204",
    family: "lattice",
    publicKeyBytes: 1312,
    signatureBytes: 2420,
    secretKeyBytes: 2560,
    variableSignature: false,
    note: "NIST's smallest module-lattice scheme. Two-kilobyte signatures do not fit a legacy transaction.",
  },
  "ml-dsa-65": {
    id: "ml-dsa-65",
    name: "ML-DSA-65",
    standard: "FIPS 204",
    family: "lattice",
    publicKeyBytes: 1952,
    signatureBytes: 3309,
    secretKeyBytes: 4032,
    variableSignature: false,
    note: "What most post-quantum wallets advertise. 3,309 bytes only fits a v1 transaction, and leaves no room for anything else.",
  },
  "slh-dsa-128s": {
    id: "slh-dsa-128s",
    name: "SLH-DSA-128s",
    standard: "FIPS 205",
    family: "hash-based",
    publicKeyBytes: 32,
    signatureBytes: 7856,
    secretKeyBytes: 64,
    variableSignature: false,
    note: "Hash-based and conservative, but far too large for any current Solana transaction.",
  },
};

/** Schemes this build can actually sign with. */
export const IMPLEMENTED: SchemeId[] = ["falcon-512", "ml-dsa-44"];

export const DOMAINS = {
  spend: "Qubit:spend-approval:v1",
  message: "Qubit:message-attestation:v1",
} as const;

/** Transaction size limits: today's legacy cap, and SIMD-0296's v1 cap. */
export const TX_LIMITS = { legacy: 1232, v1: 4096 } as const;

/**
 * Room a transaction needs before the post-quantum signature gets its share:
 * fee payer, system program, recipient, blockhash, instruction body. 256 bytes
 * is deliberately pessimistic — better to warn early than to fail at send time.
 */
export const TX_OVERHEAD = 256;

export interface Footprint {
  scheme: SchemeId;
  signatureBytes: number;
  overhead: number;
  legacy: { total: number; fits: boolean; headroom: number };
  v1: { total: number; fits: boolean; headroom: number };
  verdict: "fits-legacy" | "v1-only" | "does-not-fit";
}

export function footprint(scheme: SchemeId, signatureBytes?: number): Footprint {
  const spec = SCHEMES[scheme];
  const size = signatureBytes ?? spec.signatureBytes;
  const measure = (limit: number) => {
    const total = size + TX_OVERHEAD;
    return { total, fits: total <= limit, headroom: limit - total };
  };
  const legacy = measure(TX_LIMITS.legacy);
  const v1 = measure(TX_LIMITS.v1);
  return {
    scheme,
    signatureBytes: size,
    overhead: TX_OVERHEAD,
    legacy,
    v1,
    verdict: legacy.fits ? "fits-legacy" : v1.fits ? "v1-only" : "does-not-fit",
  };
}

export interface SpendClaim {
  domain: string;
  cluster: string;
  wallet: string;
  recipient: string;
  lamports: number;
  nonce: string;
  issuedAt: string;
}

/**
 * Canonical bytes for an attestation: fixed field order, one separator, no JSON.
 * A signature over a JSON object whose key order drifts cannot be reproduced,
 * and an attestation you cannot reproduce is not evidence.
 *
 * Lives here rather than in `pq.ts` because `pq.ts` reaches for `node:crypto`;
 * this module is pure, so the browser can build the same bytes the server does.
 */
/**
 * The exact bytes that get hashed. Kept as a string-producing function so the
 * page can show the preimage it signed: without it, the digest on chain is not
 * reproducible by anyone else, which would make the attestation unverifiable.
 */
export function claimPreimage(claim: SpendClaim): string {
  return [
    claim.domain,
    claim.cluster,
    claim.wallet,
    claim.recipient,
    String(claim.lamports),
    claim.nonce,
    claim.issuedAt,
  ].join("|");
}

export function claimBytes(claim: SpendClaim): Uint8Array {
  return new TextEncoder().encode(claimPreimage(claim));
}
