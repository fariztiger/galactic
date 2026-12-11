/**
 * Secret storage.
 *
 * Every private key this app holds is encrypted at rest with AES-256-GCM, one
 * random IV per value, and the auth tag stored beside the ciphertext. The
 * master key comes from `VAULT_KEY`; it is never derived from the database URL.
 *
 * Development fallback: if `VAULT_KEY` is absent the app derives a key from the
 * literal string below and *says so* — `vaultKeySource()` reports "development"
 * and the UI shows it, so nobody mistakes a dev instance for a hardened one.
 * In production a missing `VAULT_KEY` is a hard failure, not a silent default.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const DEV_PASSPHRASE = "qubit-development-key-do-not-use-in-production";

let cached: { key: Buffer; source: "env" | "development" } | null = null;

function masterKey() {
  if (cached) return cached;
  const configured = process.env.VAULT_KEY;
  if (!configured) {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEV_VAULT_KEY !== "true") {
      throw new Error("VAULT_KEY is required in production");
    }
    cached = { key: createHash("sha256").update(DEV_PASSPHRASE).digest(), source: "development" };
    return cached;
  }
  // 64 hex characters = 32 raw bytes. Anything else is treated as a passphrase.
  const key = /^[0-9a-f]{64}$/i.test(configured)
    ? Buffer.from(configured, "hex")
    : scryptSync(configured, "qubit-vault-v1", 32);
  cached = { key, source: "env" };
  return cached;
}

export function vaultKeySource(): "env" | "development" {
  return masterKey().source;
}

/** iv:tag:ciphertext, all base64. */
export function seal(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey().key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), ciphertext.toString("base64")].join(":");
}

export function open(sealed: string): string {
  const [iv, tag, ciphertext] = sealed.split(":");
  if (!iv || !tag || !ciphertext) throw new Error("malformed sealed value");
  const decipher = createDecipheriv("aes-256-gcm", masterKey().key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64")), decipher.final()]).toString("utf8");
}

/** scrypt, stored as salt:hash — deliberately slow and salted per password. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(key, "hex");
  return expected.length === derived.length && timingSafeEqual(derived, expected);
}

export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
