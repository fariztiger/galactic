/**
 * Wallet keys.
 *
 * A QuBit wallet holds two independent key pairs, because Solana and the
 * post-quantum world do not share a signature scheme:
 *
 *   Ed25519   — the account key. Derived from a BIP-39 phrase on the Solana
 *               default path m/44'/501'/0'/0' — the same derivation Phantom and
 *               Solflare use, so the address a user sees here is the address
 *               their phrase would produce anywhere else (this is Lifeline's
 *               trick for making a recovery phrase recognisable).
 *   Falcon-512 — the post-quantum witness. It never signs a Solana
 *               transaction; it signs a canonical spend claim that the server
 *               verifies before it will submit the Ed25519-signed transaction.
 *
 * Keeping the two separate is the point: the on-chain signature is the one
 * Solana can verify today, and the post-quantum signature is the one that still
 * means something after Ed25519 is withdrawn. Neither is decoration.
 */

import { ed25519 } from "@noble/curves/ed25519.js";
import * as bip39 from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { derivePath } from "ed25519-hd-key";
import { base58Encode, bytesToHex, fromBase64, toBase64, utf8 } from "./bytes";
import { claimBytes, pqKeypair, pqSign, pqVerify, type SchemeId, type SpendClaim } from "./pq";

/** Solana's default path. Lifeline uses the same constant. */
export const SOLANA_PATH = "m/44'/501'/0'/0'";

export interface WalletMaterial {
  mnemonic: string;
  address: string;
  /** 32-byte Ed25519 seed; base64 so it can be sealed. */
  ed25519Seed: string;
  pqScheme: SchemeId;
  pqPublicKey: string;
  pqSecretKey: string;
}

export function newMnemonic(words: 12 | 24 = 24): string {
  return bip39.generateMnemonic(wordlist, words === 24 ? 256 : 128);
}

export function normalizeMnemonic(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isValidMnemonic(phrase: string): boolean {
  try {
    return bip39.validateMnemonic(normalizeMnemonic(phrase), wordlist);
  } catch {
    return false;
  }
}

/** Phrase -> Solana address + Ed25519 seed. Same output as Phantom for this path. */
export function authorityFromMnemonic(phrase: string): { address: string; seed: Uint8Array } {
  const normalized = normalizeMnemonic(phrase);
  if (!bip39.validateMnemonic(normalized, wordlist)) throw new Error("not a valid BIP-39 phrase");
  const seed = bip39.mnemonicToSeedSync(normalized);
  const { key } = derivePath(SOLANA_PATH, bytesToHex(seed));
  const ed25519Seed = new Uint8Array(key);
  return { address: base58Encode(ed25519.getPublicKey(ed25519Seed)), seed: ed25519Seed };
}

export function addressFromSeed(seed: Uint8Array): string {
  if (seed.length !== 32) throw new Error("Ed25519 seed must be 32 bytes");
  return base58Encode(ed25519.getPublicKey(seed));
}

export function ed25519Sign(seed: Uint8Array, message: Uint8Array): Uint8Array {
  return ed25519.sign(message, seed);
}

export function ed25519Verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  try {
    return ed25519.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

/** Fresh wallet: phrase, Solana address, and a Falcon-512 witness key pair. */
export function createWalletMaterial(scheme: SchemeId = "falcon-512"): WalletMaterial {
  const mnemonic = newMnemonic();
  const { address, seed } = authorityFromMnemonic(mnemonic);
  const pq = pqKeypair(scheme);
  return {
    mnemonic,
    address,
    ed25519Seed: toBase64(seed),
    pqScheme: scheme,
    pqPublicKey: toBase64(pq.publicKey),
    pqSecretKey: toBase64(pq.secretKey),
  };
}

export interface Attestation {
  scheme: SchemeId;
  signature: string;
  publicKey: string;
  bytes: number;
  claim: SpendClaim;
}

/** Sign a spend claim with the wallet's post-quantum key. */
export function attestSpend(claim: SpendClaim, scheme: SchemeId, pqSecretKey: string): Attestation {
  const signature = pqSign(scheme, claimBytes(claim), fromBase64(pqSecretKey));
  return {
    scheme,
    signature: toBase64(signature),
    publicKey: "",
    bytes: signature.length,
    claim,
  };
}

export function verifyAttestation(claim: SpendClaim, signature: string, publicKey: string, scheme: SchemeId): boolean {
  try {
    return pqVerify(scheme, fromBase64(signature), claimBytes(claim), fromBase64(publicKey));
  } catch {
    return false;
  }
}

/** A message for the signature lab: domain-separated, so a lab signature can never be replayed as a spend. */
export function messageClaim(domain: string, address: string, message: string, nonce: string): SpendClaim {
  return {
    domain,
    cluster: "message",
    wallet: address,
    recipient: utf8(message).length > 0 ? message : "",
    lamports: 0,
    nonce,
    issuedAt: new Date().toISOString(),
  };
}
