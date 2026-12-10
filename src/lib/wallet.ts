/**
 * Wallet layer: BIP-39 seed phrase -> SLIP-0010 Ed25519 -> Solana address.
 *
 * Derivation path m/44'/501'/0'/0' is the Solana default, so a phrase entered
 * here yields the same address the account would have in Phantom/Solflare.
 * That matters for a recovery tool: the user has to recognise their own
 * account before they will trust it with a backup key.
 */

import { ed25519 } from '@noble/curves/ed25519.js';
import * as bip39 from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { derivePath } from 'ed25519-hd-key';
import { base58Decode, base58Encode, bytesToHex, utf8 } from './bytes';

export const SOLANA_DERIVATION_PATH = "m/44'/501'/0'/0'";

export interface Authority {
  /** Base58 Ed25519 public key — this *is* the Solana address. */
  address: string;
  /** 32-byte Ed25519 seed. Browser-local only; never leaves the page. */
  secretSeed: Uint8Array;
  publicKey: Uint8Array;
}

export function generateMnemonic(words: 12 | 24 = 24): string {
  return bip39.generateMnemonic(wordlist, words === 24 ? 256 : 128);
}

export function validateMnemonic(phrase: string): boolean {
  return bip39.validateMnemonic(phrase.trim().replace(/\s+/g, ' '), wordlist);
}

export function normalizeMnemonic(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Derive the Solana default-path authority from a BIP-39 phrase. */
export function authorityFromMnemonic(phrase: string): Authority {
  const normalized = normalizeMnemonic(phrase);
  if (!validateMnemonic(normalized)) {
    throw new Error('Not a valid BIP-39 phrase (check the words and checksum).');
  }
  const seed = bip39.mnemonicToSeedSync(normalized);
  const seedHex = bytesToHex(seed);
  const { key } = derivePath(SOLANA_DERIVATION_PATH, seedHex);
  const secretSeed = new Uint8Array(key);
  const publicKey = ed25519.getPublicKey(secretSeed);
  return { address: base58Encode(publicKey), secretSeed, publicKey };
}

/** Rebuild an authority from a raw 32-byte seed (used by fixtures/tests). */
export function authorityFromSeed(secretSeed: Uint8Array): Authority {
  if (secretSeed.length !== 32) throw new Error('authority seed must be 32 bytes');
  const publicKey = ed25519.getPublicKey(secretSeed);
  return { address: base58Encode(publicKey), secretSeed, publicKey };
}

export function ed25519Sign(secretSeed: Uint8Array, message: string | Uint8Array): Uint8Array {
  const bytes = typeof message === 'string' ? utf8(message) : message;
  return ed25519.sign(bytes, secretSeed);
}

export function ed25519Verify(
  signature: Uint8Array,
  message: string | Uint8Array,
  publicKey: Uint8Array,
): boolean {
  const bytes = typeof message === 'string' ? utf8(message) : message;
  try {
    return ed25519.verify(signature, bytes, publicKey);
  } catch {
    return false;
  }
}

/** Check that a string is a plausible base58 32-byte account key. */
export function isValidAddress(value: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  try {
    return base58Decode(value).length === 32;
  } catch {
    return false;
  }
}
