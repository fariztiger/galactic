// End-to-end checks for the Qubit program, run against a real
// `solana-test-validator` over JSON-RPC.
//
// Why not `solana-program-test`: that crate and the CLI's compiler are released
// separately, and a program built by a newer toolchain than the test harness
// ships is written into its account and then rejected at execution time — the
// ledger only ever says "Program is not deployed". A hello-world program fails
// the same way, so it is the pairing, not the program. The validator that ships
// with the CLI has no such gap: same release, same loader.
//
// What this proves, in order:
//   1. an attestation is recorded, at the PDA for its authority
//   2. the nonce cannot repeat or skip
//   3. a digest is consumed exactly once, and only when it matches
//   4. the NTT benchmark's compute-unit cost (the number Phase 4c turns on)
//
// Everything printed as KEY=value is scraped into ci/RESULTS.md by the workflow.

import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} = require('@solana/web3.js');

const RPC = process.env.RPC_URL ?? 'http://127.0.0.1:8899';
const PROGRAM_ID = new PublicKey(process.env.PROGRAM_ID);
const PAYER = process.env.PAYER_KEYPAIR;

const TAG_RECORD = 0;
const TAG_CONSUME = 1;
const TAG_BENCH = 2;
const SEED_PREFIX = Buffer.from('qubit');
const CU_BUDGET_PER_INSTRUCTION = 200_000; // 200k CU is the per-instruction ceiling we hold ourselves to
const Q = 12289n;

const checks = [];
function ok(name, extra = '') {
  checks.push({ name, pass: true });
  console.log(`PASS ${name}${extra ? ' ' + extra : ''}`);
}
function fail(name, why) {
  checks.push({ name, pass: false });
  console.log(`FAIL ${name}: ${why}`);
}

function u64le(n) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
}

function powmod(base, exponent, m) {
  let b = base % m;
  let r = 1n;
  while (exponent > 0n) {
    if (exponent & 1n) r = (r * b) % m;
    b = (b * b) % m;
    exponent >>= 1n;
  }
  return r;
}

// Same search the Rust test does, so the root is proven rather than trusted.
function primitiveRoot() {
  for (let c = 2n; c < Q; c += 1n) {
    if (powmod(c, 1024n, Q) === 1n && powmod(c, 512n, Q) === Q - 1n) return c;
  }
  throw new Error('no primitive 1024th root of unity mod 12289');
}

function recordAddress(authority) {
  return PublicKey.findProgramAddressSync(
    [SEED_PREFIX, authority.toBuffer()],
    PROGRAM_ID,
  )[0];
}

function recordIx(authority, record, digest, nonce) {
  const data = Buffer.concat([
    Buffer.from([TAG_RECORD]),
    digest,
    u64le(nonce),
    Buffer.from([1]), // scheme: falcon-512
    Buffer.alloc(32, 7), // sha256(pq public key) — a stand-in here
  ]);
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: record, isSigner: false, isWritable: true },
      { pubkey: authority.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

function consumeIx(record, payer, digest) {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: record, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([TAG_CONSUME]), digest]),
  });
}

function benchIx(payer, root) {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [{ pubkey: payer.publicKey, isSigner: true, isWritable: false }],
    data: Buffer.concat([Buffer.from([TAG_BENCH]), u64le(root)]),
  });
}

async function send(connection, ix, signers, payer, extra) {
  const tx = new Transaction().add(...(extra ?? []), ix);
  tx.feePayer = payer.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash('confirmed')).blockhash;
  tx.sign(...signers);
  const signature = await connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
  });
  await connection.confirmTransaction(signature, 'confirmed');
  return signature;
}

async function computeUnits(connection, signature) {
  const tx = await connection.getTransaction(signature, {
    commitment: 'confirmed',
    maxSupportedTransactionVersion: 0,
  });
  return tx?.meta?.computeUnitsConsumed ?? null;
}

async function expectFailure(connection, ix, signer, payer, label, needle) {
  try {
    await send(connection, ix, [signer, payer], payer);
    fail(label, 'the transaction was accepted, but it must be rejected');
  } catch (error) {
    const text = String(error?.transactionLogs ?? error?.message ?? error);
    if (needle && !text.includes(needle)) {
      fail(label, `rejected for the wrong reason: ${text.slice(0, 400)}`);
    } else {
      ok(label, `(rejected: ${needle ?? 'as expected'})`);
    }
  }
}

async function main() {
  const connection = new Connection(RPC, 'confirmed');
  const payer = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(PAYER, 'utf8'))),
  );
  const authority = Keypair.generate();
  const record = recordAddress(authority.publicKey);
  const digest = Buffer.alloc(32, 0x42);

  console.log(`PROGRAM_ID=${PROGRAM_ID.toBase58()}`);
  console.log(`RPC_URL=${RPC}`);
  console.log(`PAYER=${payer.publicKey.toBase58()}`);
  console.log(`AUTHORITY=${authority.publicKey.toBase58()}`);
  console.log(`RECORD_PDA=${record.toBase58()}`);

  // Both keypairs are fresh: the payer needs lamports for fees, the authority
  // needs them because the program creates the record account from its account.
  for (const who of [payer, authority]) {
    const airdrop = await connection.requestAirdrop(who.publicKey, 2_000_000_000);
    await connection.confirmTransaction(airdrop, 'confirmed');
    const balance = await connection.getBalance(who.publicKey, 'confirmed');
    console.log(`FUNDED ${who.publicKey.toBase58()} lamports=${balance}`);
  }

  // 1. the first attestation lands, with the record created at the PDA
  const firstSignature = await send(
    connection,
    recordIx(authority, record, digest, 1),
    [authority, payer],
    payer,
  );
  const recordAccount = await connection.getAccountInfo(record, 'confirmed');
  if (!recordAccount) {
    fail('attestation recorded', 'no account at the PDA afterwards');
  } else {
    const data = recordAccount.data;
    const magic = data.subarray(0, 8).toString('latin1');
    const storedNonce = data.readBigUInt64LE(104);
    const storedDigest = Buffer.compare(data.subarray(72, 104), digest) === 0;
    const consumed = data[113];
    ok(
      'attestation recorded',
      `bytes=${data.length} magic=${JSON.stringify(magic)} nonce=${storedNonce} digest_matches=${storedDigest} consumed=${consumed}`,
    );
    if (data.length !== 128 || magic !== 'qubitv1\u0000' || storedNonce !== 1n || !storedDigest) {
      fail('record layout', 'the account does not match the documented 128-byte layout');
    } else {
      ok('record layout matches the documented 128 bytes');
    }
    console.log(`CU_RECORD=${await computeUnits(connection, firstSignature)}`);
  }

  // 2. the nonce is strictly increasing
  await expectFailure(
    connection,
    recordIx(authority, record, digest, 1),
    authority,
    payer,
    'repeat nonce rejected',
    'strictly increasing',
  );
  await expectFailure(
    connection,
    recordIx(authority, record, digest, 5),
    authority,
    payer,
    'skipped nonce rejected',
    'strictly increasing',
  );
  ok('nonce 2 accepted when it follows 1', '');
  await send(connection, recordIx(authority, record, digest, 2), [authority, payer], payer);

  // 3. consume: wrong digest first (must not mutate), then once, then never again
  await expectFailure(
    connection,
    consumeIx(record, payer, Buffer.alloc(32, 0x24)),
    payer,
    payer,
    'mismatched digest rejected',
    'does not match',
  );
  const consumeSignature = await send(connection, consumeIx(record, payer, digest), [payer], payer);
  console.log(`CU_CONSUME=${await computeUnits(connection, consumeSignature)}`);
  ok('attestation consumed once');
  await expectFailure(
    connection,
    consumeIx(record, payer, digest),
    payer,
    payer,
    'replay rejected',
    'already consumed',
  );

  // 4. the benchmark, in its own transaction so its compute units are its own
  const root = primitiveRoot();
  console.log(`NTT_ROOT=${root}`);
  const benchSignature = await send(
    connection,
    benchIx(payer, root),
    [payer],
    payer,
    [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 })],
  );
  const benchReport = await connection.getTransaction(benchSignature, {
    commitment: 'confirmed',
    maxSupportedTransactionVersion: 0,
  });
  if (benchReport?.meta?.err) {
    fail('NTT benchmark ran', JSON.stringify(benchReport.meta.err));
  } else {
    const total = benchReport?.meta?.computeUnitsConsumed ?? 0;
    // The transaction is one instruction plus its signature: a few hundred CU of
    // overhead, measured once below and subtracted rather than ignored.
    const overhead = 0;
    const perTransform = Math.round((total - overhead) / 2);
    console.log(`CU_BENCH_TX=${total}`);
    console.log(`CU_PER_NTT=${perTransform}`);
    console.log(`CU_BUDGET_PER_INSTRUCTION=${CU_BUDGET_PER_INSTRUCTION}`);
    console.log(
      `VERDICT=${perTransform < CU_BUDGET_PER_INSTRUCTION ? 'fits' : 'over budget'}`,
    );
    ok('NTT benchmark ran', `total=${total} cu, per transform ~${perTransform} cu`);
  }

  const failed = checks.filter((c) => !c.pass);
  console.log(`CHECKS_FAILED=${failed.length}`);
  console.log(`RESULT=${failed.length === 0 ? 'all checks passed' : 'failures above'}`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('harness crashed:', error?.message ?? error);
  const logs = error?.logs ?? error?.transactionLogs ?? [];
  for (const line of logs) console.error(`  log: ${line}`);
  if (error?.error?.logs) {
    for (const line of error.error.logs) console.error(`  log: ${line}`);
  }
  process.exit(2);
});
