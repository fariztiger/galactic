import { ed25519 } from '@noble/curves/ed25519.js';
import { base58Encode } from '../dist/index.js';

/** A throwaway Ed25519 authority, standing in for a wallet's owner key. */
export function makeAuthority() {
  const secret = ed25519.utils.randomSecretKey();
  const publicKey = ed25519.getPublicKey(secret);
  return {
    secret,
    publicKey,
    address: base58Encode(publicKey),
    sign(message) {
      return ed25519.sign(new TextEncoder().encode(message), secret);
    },
  };
}

export const bytes = (text) => new TextEncoder().encode(text);
