/**
 * Arm a recovery slot.
 *
 * Run: node examples/arm-a-slot.mjs
 *
 * The whole registration flow a wallet needs: build the canonical message, sign
 * it twice (classical authority + proof of possession), encode the instruction,
 * and check it against the rule set before sending anything.
 */

import { ed25519 } from '@noble/curves/ed25519.js';
import {
  base58Encode,
  createProvider,
  encodeRegisterInstruction,
  footprintFor,
  describeFootprint,
  registerSlotMessage,
  transactionSize,
  verifyRegistration,
} from '../dist/index.js';

const scheme = 'falcon-512';
const provider = createProvider(scheme);

const authoritySecret = ed25519.utils.randomSecretKey();
const authority = base58Encode(ed25519.getPublicKey(authoritySecret));

const keys = provider.keygen();
const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex');
const now = Math.floor(Date.now() / 1000);

const message = registerSlotMessage({
  cluster: 'devnet',
  authority,
  scheme,
  publicKey: keys.publicKey,
  nonce,
  issuedAt: now,
  expiresAt: now + 900,
});

console.log('--- what the user is asked to approve ---');
console.log(message);
console.log();

const publicKey = keys.publicKey;
const proofOfPossession = provider.sign(new TextEncoder().encode(message), keys.secretKey);
const authoritySignature = ed25519.sign(new TextEncoder().encode(message), authoritySecret);

const data = encodeRegisterInstruction({
  scheme,
  publicKey,
  signature: proofOfPossession,
  nonce,
  issuedAt: now,
  expiresAt: now + 900,
});

console.log('--- what the network receives ---');
console.log(`instruction data : ${data.length} B`);
console.log(`transaction      : ${transactionSize(data.length)} B (${describeFootprint(footprintFor(scheme, 'register'))})`);
console.log(`first bytes      : ${Buffer.from(data.subarray(0, 8)).toString('hex')}`);
console.log();

const report = verifyRegistration({
  authority,
  scheme,
  publicKey,
  message,
  authoritySignature,
  proofOfPossession,
  nonce,
  issuedAt: now,
  expiresAt: now + 900,
  existingSlots: [],
  now,
});

console.log('--- rules checked before signing ---');
for (const check of report.checks) {
  console.log(`  ${check.ok ? 'ok  ' : 'FAIL'}  ${check.label}`);
}
console.log();
console.log(report.ok ? 'Ready to send.' : 'Do not send: a required rule failed.');
process.exitCode = report.ok ? 0 : 1;
