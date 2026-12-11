/**
 * Phase 1: keys.
 *
 * If any of these fail, the app is storing shop-window cryptography again.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { base58Decode, isValidAddress } from "../src/lib/bytes";
import {
  addressFromSeed,
  attestSpend,
  authorityFromMnemonic,
  createWalletMaterial,
  verifyAttestation,
} from "../src/lib/keys";
import { DOMAINS } from "../src/lib/footprint";

// A fixed BIP-39 phrase so the derived address can be compared across runs.
const PHRASE = "legal winner thank year wave sausage worth useful legal winner thank yellow";

test("a phrase derives a real 32-byte Solana address", () => {
  const { address, seed } = authorityFromMnemonic(PHRASE);
  assert.equal(seed.length, 32);
  assert.equal(isValidAddress(address), true);
  assert.equal(base58Decode(address).length, 32);
});

test("derivation is deterministic and phrase-dependent", () => {
  const first = authorityFromMnemonic(PHRASE);
  const second = authorityFromMnemonic(PHRASE.toUpperCase()); // normalised
  assert.equal(first.address, second.address);
  const other = authorityFromMnemonic("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");
  assert.notEqual(first.address, other.address);
});

test("seed -> address matches the phrase derivation", () => {
  const { address, seed } = authorityFromMnemonic(PHRASE);
  assert.equal(addressFromSeed(seed), address);
});

test("an invalid phrase is rejected, not silently accepted", () => {
  assert.throws(() => authorityFromMnemonic("not a phrase at all"));
});

test("a new wallet has a distinct address and a Falcon-512 witness key", () => {
  const wallet = createWalletMaterial("falcon-512");
  assert.equal(isValidAddress(wallet.address), true);
  assert.equal(wallet.pqScheme, "falcon-512");
  assert.equal(Buffer.from(wallet.pqPublicKey, "base64").length, 897);
  assert.ok(wallet.mnemonic.split(" ").length >= 12);
  const second = createWalletMaterial("falcon-512");
  assert.notEqual(second.address, wallet.address);
});

test("spend attestations verify, and only for the claim that was signed", () => {
  const wallet = createWalletMaterial("falcon-512");
  const claim = {
    domain: DOMAINS.spend,
    cluster: "devnet",
    wallet: wallet.address,
    recipient: "8vRm4tNz7qW2kJ6fBa9xDc3hL5pY1sGu0eTi8nF4w2A",
    lamports: 2_500_000,
    nonce: "9f1d0c4e-0000-4000-8000-000000000001",
    issuedAt: "2026-12-11T09:00:00.000Z",
  };
  const attestation = attestSpend(claim, "falcon-512", wallet.pqSecretKey);
  assert.equal(verifyAttestation(claim, attestation.signature, wallet.pqPublicKey, "falcon-512"), true);
  // Same key, different amount: the signature must not carry over.
  assert.equal(verifyAttestation({ ...claim, lamports: 25_000_000 }, attestation.signature, wallet.pqPublicKey, "falcon-512"), false);
  // Same claim, different wallet: same answer.
  assert.equal(verifyAttestation(claim, attestation.signature, createWalletMaterial().pqPublicKey, "falcon-512"), false);
  // Signature sizes are real Falcon sizes, not a fixed 64-byte stub.
  assert.ok(attestation.bytes > 500 && attestation.bytes <= 666, `unexpected signature size ${attestation.bytes}`);
});

test("ML-DSA-44 also works, because the registry is not decorative", () => {
  const wallet = createWalletMaterial("ml-dsa-44");
  const claim = {
    domain: DOMAINS.spend,
    cluster: "devnet",
    wallet: wallet.address,
    recipient: wallet.address,
    lamports: 1,
    nonce: "9f1d0c4e-0000-4000-8000-000000000002",
    issuedAt: "2026-12-11T09:00:00.000Z",
  };
  const attestation = attestSpend(claim, "ml-dsa-44", wallet.pqSecretKey);
  assert.equal(verifyAttestation(claim, attestation.signature, wallet.pqPublicKey, "ml-dsa-44"), true);
  assert.equal(attestation.bytes, 2420);
});
