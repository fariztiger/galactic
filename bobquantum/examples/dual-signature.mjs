/**
 * The two-signature rule, and what changes when Ed25519 dies.
 *
 * Run: node examples/dual-signature.mjs
 *
 * Guarded mode needs both keys. Emergency mode needs only the post-quantum one,
 * because a signature under a withdrawn scheme proves nothing. This script runs
 * the same recovery twice under both policies and prints what each rule did.
 */

import { ed25519 } from '@noble/curves/ed25519.js';
import {
  DEFAULT_NETWORK,
  base58Encode,
  createProvider,
  recoverAuthorityMessage,
  verifyRecovery,
  withdraw,
} from '../dist/index.js';

const scheme = 'falcon-512';
const provider = createProvider(scheme);
const keys = provider.keygen();

const authoritySecret = ed25519.utils.randomSecretKey();
const authority = base58Encode(ed25519.getPublicKey(authoritySecret));
const nextAuthority = base58Encode(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));

const now = Math.floor(Date.now() / 1000);
const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex');
const reason = 'Phone lost';

const message = recoverAuthorityMessage({
  cluster: 'devnet',
  authority,
  newAuthority: nextAuthority,
  scheme,
  slotIndex: 0,
  nonce,
  issuedAt: now,
  expiresAt: now + 900,
  reason,
});

const pqSignature = provider.sign(new TextEncoder().encode(message), keys.secretKey);
const authoritySignature = ed25519.sign(new TextEncoder().encode(message), authoritySecret);

const base = {
  authority,
  newAuthority: nextAuthority,
  slot: { scheme, status: 'active', publicKey: keys.publicKey },
  slotIndex: 0,
  message,
  pqSignature,
  nonce,
  issuedAt: now,
  expiresAt: now + 900,
  reason,
  usedNonces: [],
  now,
};

function show(title, report) {
  console.log(`\n${title}`);
  for (const check of report.checks) {
    const mark = check.bypassed ? 'skip' : check.ok ? 'ok  ' : 'FAIL';
    console.log(`  ${mark}  ${check.label}`);
  }
  console.log(`  → ${report.mode} mode, ${report.ok ? 'accepted' : 'rejected'}`);
}

// 1. Guarded: attacker stole the PQ key but not the wallet's classical key.
show(
  'Guarded mode, PQ signature only (an attacker with the stolen seed):',
  verifyRecovery({ ...base, network: DEFAULT_NETWORK }),
);

// 2. Guarded: the real owner, holding both keys.
show('Guarded mode, both signatures (the owner):', verifyRecovery({ ...base, network: DEFAULT_NETWORK, authoritySignature }));

// 3. Emergency: Ed25519 is withdrawn, so the guard rule is skipped on purpose.
const emergency = withdraw(DEFAULT_NETWORK, 'ed25519');
show(
  'Emergency mode, PQ signature only (Ed25519 withdrawn):',
  verifyRecovery({ ...base, network: emergency }),
);

console.log('\nThe bypass is reported, never silent: a reviewer can see the rule was skipped.');
