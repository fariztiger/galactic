/**
 * Phase 4a: the anchor digest.
 *
 * The chain carries a commitment to the exact bytes that were attested. These
 * tests pin the properties that make that useful: deterministic, domain-bound,
 * and sensitive to a single changed character.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { DOMAINS, claimBytes, claimDigest, pqKeyHash, type SpendClaim } from "../src/lib/pq";

const claim: SpendClaim = {
  domain: DOMAINS.spend,
  cluster: "devnet",
  wallet: "7xKp9jWnR4tV2mLs8hFqB6eYdA3cUz5NwG1kHf3f9A",
  recipient: "HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk",
  lamports: 50_000_000,
  nonce: "9f1d0c4e-0000-4000-8000-000000000001",
  issuedAt: "2026-12-11T09:00:00.000Z",
};

test("the digest is a deterministic 32-byte hex string", () => {
  const digest = claimDigest(claim);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(claimDigest({ ...claim }), digest);
});

test("one changed character changes the digest", () => {
  const base = claimDigest(claim);
  assert.notEqual(claimDigest({ ...claim, lamports: claim.lamports + 1 }), base);
  assert.notEqual(claimDigest({ ...claim, recipient: `${claim.recipient}x` }), base);
  assert.notEqual(claimDigest({ ...claim, nonce: "9f1d0c4e-0000-4000-8000-000000000002" }), base);
});

test("domains are separated, so a lab signature can never pass as a spend", () => {
  const spend = claimDigest(claim);
  const lab = claimDigest({ ...claim, domain: DOMAINS.message });
  assert.notEqual(spend, lab);
});

test("the post-quantum key fingerprint is a 32-byte hash of the key", () => {
  // The record stores a fingerprint, not the key: a Falcon-512 public key is 897
  // bytes and the record is 128, of which only 32 are available for this field.
  const publicKey = Buffer.alloc(897, 7).toString("base64");
  const hash = pqKeyHash(publicKey);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(pqKeyHash(publicKey), hash);
  assert.notEqual(pqKeyHash(Buffer.alloc(897, 8).toString("base64")), hash);
});

test("canonical bytes are pipe-joined in a fixed order", () => {
  const text = Buffer.from(claimBytes(claim)).toString("utf8");
  assert.equal(text, [claim.domain, claim.cluster, claim.wallet, claim.recipient, String(claim.lamports), claim.nonce, claim.issuedAt].join("|"));
});
