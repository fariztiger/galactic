/**
 * The budget maths, checked against the numbers bobquantum ships.
 * If these drift, the UI starts lying about what fits on Solana.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { SCHEMES, TX_LIMITS, TX_OVERHEAD, footprint } from "../src/lib/footprint";

test("signature sizes match the standards", () => {
  assert.equal(SCHEMES["falcon-512"].signatureBytes, 666);
  assert.equal(SCHEMES["falcon-512"].publicKeyBytes, 897);
  assert.equal(SCHEMES["ml-dsa-44"].signatureBytes, 2420);
  assert.equal(SCHEMES["ml-dsa-65"].signatureBytes, 3309);
  assert.equal(SCHEMES["slh-dsa-128s"].signatureBytes, 7856);
  assert.equal(TX_LIMITS.legacy, 1232);
  assert.equal(TX_LIMITS.v1, 4096);
});

test("Falcon-512 fits a legacy transaction", () => {
  const math = footprint("falcon-512");
  assert.equal(math.verdict, "fits-legacy");
  assert.equal(math.legacy.total, 666 + TX_OVERHEAD);
  assert.equal(math.legacy.headroom, 1232 - 666 - TX_OVERHEAD);
  assert.ok(math.legacy.headroom > 250);
});

test("ML-DSA-65 does not fit a legacy transaction, only a v1 one", () => {
  const math = footprint("ml-dsa-65");
  assert.equal(math.legacy.fits, false);
  assert.equal(math.v1.fits, true);
  assert.equal(math.verdict, "v1-only");
  assert.ok(math.legacy.headroom < 0);
});

test("SLH-DSA-128s fits nothing", () => {
  assert.equal(footprint("slh-dsa-128s").verdict, "does-not-fit");
});

test("an observed variable-length Falcon signature is measured, not assumed", () => {
  const math = footprint("falcon-512", 654);
  assert.equal(math.signatureBytes, 654);
  assert.equal(math.legacy.total, 654 + TX_OVERHEAD);
});
