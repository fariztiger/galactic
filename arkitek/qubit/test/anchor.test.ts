/**
 * Phase 4a: the anchor digest.
 *
 * The chain carries a commitment to the exact bytes that were attested. These
 * tests pin the properties that make that useful: deterministic, domain-bound,
 * and sensitive to a single changed character.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { DOMAINS, anchorMemo, claimBytes, claimDigest, type SpendClaim } from "../src/lib/pq";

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

test("the memo is a versioned, inspectable string", () => {
  const memo = anchorMemo(claimDigest(claim));
  assert.match(memo, /^qubit:v1:[0-9a-f]{64}$/);
  // 9-byte prefix + 64 hex characters: an ordinary memo, far inside any limit.
  assert.equal(memo.length, 73); // "qubit:v1:" is 9 chars
});

test("canonical bytes are pipe-joined in a fixed order", () => {
  const text = Buffer.from(claimBytes(claim)).toString("utf8");
  assert.equal(text, [claim.domain, claim.cluster, claim.wallet, claim.recipient, String(claim.lamports), claim.nonce, claim.issuedAt].join("|"));
});
