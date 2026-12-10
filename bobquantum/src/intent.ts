/**
 * Authorization intents.
 *
 * An intent is the thing a PQ key actually signs: "this vault may move this
 * asset to this destination, once, before this time, in this cluster and
 * program". It is a versioned JSON tuple rather than a Solana message, because
 * a PQ signature does not replace a Solana transaction signature — it
 * authorises one.
 *
 * Encoding rules (all enforced, all tested):
 *   - every string field must be a non-empty string, trimmed, at most 1024 chars
 *   - `amount` must be a *string* of canonical base-unit digits — numbers are
 *     rejected, because JSON.stringify(1000) and JSON.stringify('1000') are
 *     different bytes and a verifier compares bytes
 *   - `expiresAt` must be a positive safe integer of Unix seconds
 *   - field order is fixed by the tuple, so object key order cannot matter
 */

export const INTENT_VERSION = 'BobQuantum:authorization:v1';

/** The tuple layout, exported so documentation and verifiers cannot drift. */
export const INTENT_FIELDS = [
  'cluster',
  'programId',
  'vault',
  'action',
  'destination',
  'asset',
  'amount',
  'nonce',
  'expiresAt',
] as const;

export type IntentField = (typeof INTENT_FIELDS)[number];

export interface AuthorizationIntent {
  cluster: string;
  programId: string;
  vault: string;
  action: string;
  destination: string;
  asset: string;
  /** Base units, canonical unsigned integer string. Never a number. */
  amount: string;
  nonce: string;
  /** Unix seconds. */
  expiresAt: number;
}

const MAX_FIELD_LENGTH = 1024;
const STRING_FIELDS = [
  'cluster',
  'programId',
  'vault',
  'action',
  'destination',
  'asset',
  'nonce',
] as const;

function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string') {
    throw new TypeError(`${key} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new TypeError(`${key} is required`);
  if (trimmed.length > MAX_FIELD_LENGTH) {
    throw new TypeError(`${key} must be at most ${MAX_FIELD_LENGTH} characters`);
  }
  return trimmed;
}

/** Validate and normalise any object into an AuthorizationIntent. */
export function normalizeIntent(input: AuthorizationIntent): AuthorizationIntent {
  if (!input || typeof input !== 'object') throw new TypeError('intent must be an object');
  const record = input as unknown as Record<string, unknown>;

  const normalized: Partial<AuthorizationIntent> = {};
  for (const key of STRING_FIELDS) {
    normalized[key] = requireString(record, key);
  }

  // `amount` is deliberately checked with a typeof first: a regex alone would
  // coerce 1000 to "1000" and let a number through, producing different bytes
  // for the same intent depending on how the caller typed it.
  if (typeof record.amount !== 'string') {
    throw new TypeError('amount must be a canonical unsigned integer string');
  }
  if (!/^(0|[1-9][0-9]*)$/.test(record.amount)) {
    throw new TypeError('amount must be a canonical unsigned integer string');
  }
  if (record.amount.length > 78) {
    throw new TypeError('amount must fit in 256 bits');
  }
  normalized.amount = record.amount;

  if (!Number.isSafeInteger(record.expiresAt) || (record.expiresAt as number) <= 0) {
    throw new TypeError('expiresAt must be a positive Unix-seconds integer');
  }
  normalized.expiresAt = record.expiresAt as number;

  return Object.freeze(normalized) as AuthorizationIntent;
}

/**
 * Deterministic tuple encoding. Two intents with equal fields always produce
 * byte-identical output, regardless of how the object was constructed.
 */
export function encodeIntent(intent: AuthorizationIntent): Uint8Array {
  const safe = normalizeIntent(intent);
  const tuple = [
    INTENT_VERSION,
    safe.cluster,
    safe.programId,
    safe.vault,
    safe.action,
    safe.destination,
    safe.asset,
    safe.amount,
    safe.nonce,
    safe.expiresAt,
  ];
  return new TextEncoder().encode(JSON.stringify(tuple));
}

/** Inverse of encodeIntent, with the same validation applied. */
export function decodeIntent(bytes: Uint8Array): AuthorizationIntent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new TypeError('intent is not valid UTF-8 JSON');
  }
  if (!Array.isArray(parsed)) throw new TypeError('intent must be a JSON array');
  if (parsed.length !== INTENT_FIELDS.length + 1) {
    throw new TypeError(`intent must have ${INTENT_FIELDS.length + 1} elements`);
  }
  if (parsed[0] !== INTENT_VERSION) {
    throw new TypeError(`unexpected intent version: ${String(parsed[0])}`);
  }
  const [, cluster, programId, vault, action, destination, asset, amount, nonce, expiresAt] =
    parsed as [unknown, unknown, unknown, unknown, unknown, unknown, unknown, unknown, unknown, unknown];

  return normalizeIntent({
    cluster: cluster as string,
    programId: programId as string,
    vault: vault as string,
    action: action as string,
    destination: destination as string,
    asset: asset as string,
    amount: amount as string,
    nonce: nonce as string,
    expiresAt: expiresAt as number,
  });
}

/** True when the intent's expiry is in the past. Verify this *before* signing. */
export function isExpired(intent: AuthorizationIntent, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return intent.expiresAt <= nowSeconds;
}
