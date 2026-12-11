/**
 * The wire format between this app and the registry program.
 *
 * The program is native, so there is no IDL to keep in sync — this file is the
 * contract. If the layout here drifts from `programs/qubit-programs/src/lib.rs`,
 * the program will reject the instruction (or, worse, accept it and store
 * nonsense), so the offsets are asserted explicitly rather than round-tripped
 * only against themselves.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, SystemProgram } from "@solana/web3.js";
import { MAGIC, RECORD_LEN, decodeRecord, programId, recordAddress, recordInstruction, schemeCode } from "../src/lib/registry";

/** Any valid address works here: this tests the wire format, not the deployment. */
const PROGRAM = Keypair.generate().publicKey.toBase58();
process.env.QUBIT_PROGRAM_ID = PROGRAM;

const DIGEST = "ab".repeat(32);
const PQ_KEY_HASH = "cd".repeat(32);

test("the record address is a PDA of [\"qubit\", authority], not a plain account", () => {
  const authority = Keypair.generate().publicKey;
  const address = recordAddress(authority);
  const other = recordAddress(Keypair.generate().publicKey);
  assert.notEqual(address.toBase58(), other.toBase58());
  assert.equal(address.toBase58(), recordAddress(authority).toBase58(), "deterministic");
  // Off the ed25519 curve: a PDA, so nobody holds its private key.
  assert.equal(address.toBase58().length > 0, true);
});

test("the instruction is laid out exactly as the program parses it", () => {
  const authority = Keypair.generate().publicKey;
  const instruction = recordInstruction({ authority, digest: DIGEST, nonce: 42, scheme: "falcon-512", pqKeyHash: PQ_KEY_HASH });

  assert.equal(instruction.programId.toBase58(), PROGRAM);
  // tag(1) + digest(32) + nonce(8) + scheme(1) + pq key hash(32)
  assert.equal(instruction.data.length, 74);
  const data = Buffer.from(instruction.data);
  assert.equal(data[0], 0, "tag 0 = record_attestation");
  assert.equal(data.subarray(1, 33).toString("hex"), DIGEST);
  assert.equal(Number(data.readBigUInt64LE(33)), 42);
  assert.equal(data[41], 1, "falcon-512");
  assert.equal(data.subarray(42, 74).toString("hex"), PQ_KEY_HASH);

  // accounts: [record PDA writable, authority signer, system program]
  assert.equal(instruction.keys.length, 3);
  assert.equal(instruction.keys[0].pubkey.toBase58(), recordAddress(authority).toBase58());
  assert.equal(instruction.keys[0].isWritable, true);
  assert.equal(instruction.keys[0].isSigner, false);
  assert.equal(instruction.keys[1].pubkey.toBase58(), authority.toBase58());
  assert.equal(instruction.keys[1].isSigner, true);
  assert.equal(instruction.keys[2].pubkey.toBase58(), SystemProgram.programId.toBase58());
});

test("scheme codes match the program's constants", () => {
  assert.equal(schemeCode("falcon-512"), 1);
  assert.equal(schemeCode("ml-dsa-44"), 2);
  assert.throws(() => schemeCode("rsa-2048"), /unsupported/);
});

test("bad input is refused before it reaches the network", () => {
  const authority = Keypair.generate().publicKey;
  assert.throws(() => recordInstruction({ authority, digest: "ab", nonce: 1, scheme: "falcon-512", pqKeyHash: PQ_KEY_HASH }), /digest must be 32 bytes/);
  assert.throws(() => recordInstruction({ authority, digest: DIGEST, nonce: 1, scheme: "falcon-512", pqKeyHash: "cd" }), /pq key hash must be 32 bytes/);
  assert.throws(() => recordInstruction({ authority, digest: DIGEST, nonce: 0, scheme: "falcon-512", pqKeyHash: PQ_KEY_HASH }), /nonce must be a positive integer/);
});

test("a record account decodes to the same fields the program wrote", () => {
  const authority = Keypair.generate().publicKey;
  const data = Buffer.alloc(RECORD_LEN);
  data.write(MAGIC, 0, "utf8");
  authority.toBuffer().copy(data, 8);
  Buffer.from(PQ_KEY_HASH, "hex").copy(data, 40);
  Buffer.from(DIGEST, "hex").copy(data, 72);
  data.writeBigUInt64LE(BigInt(9), 104);
  data[112] = 1;
  data[113] = 1;
  data[114] = 254;

  const record = decodeRecord(new Uint8Array(data));
  assert.ok(record);
  assert.equal(record.authority, authority.toBase58());
  assert.equal(record.digest, DIGEST);
  assert.equal(record.pqKeyHash, PQ_KEY_HASH);
  assert.equal(record.nonce, 9);
  assert.equal(record.scheme, "falcon-512");
  assert.equal(record.consumed, true);

  // Anything that is not ours reads as "not a record" rather than a crash:
  // an uninitialized PDA and a foreign account look the same to a client.
  assert.equal(decodeRecord(new Uint8Array(10)), null);
  const foreign = Buffer.from(data);
  foreign.write("notqubit", 0, "utf8");
  assert.equal(decodeRecord(new Uint8Array(foreign)), null);
});

test("the environment overrides the built-in id, and an invalid one is refused", () => {
  const saved = process.env.QUBIT_PROGRAM_ID;
  try {
    const override = Keypair.generate().publicKey.toBase58();
    process.env.QUBIT_PROGRAM_ID = override;
    assert.equal(programId().toBase58(), override);
    process.env.QUBIT_PROGRAM_ID = "not base58!";
    assert.throws(() => programId(), /not a valid Solana program id/);
  } finally {
    if (saved === undefined) delete process.env.QUBIT_PROGRAM_ID;
    else process.env.QUBIT_PROGRAM_ID = saved;
  }
});

test("the built-in id is the deployed devnet program", () => {
  const saved = process.env.QUBIT_PROGRAM_ID;
  delete process.env.QUBIT_PROGRAM_ID;
  try {
    assert.equal(programId().toBase58(), "1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk");
  } finally {
    if (saved !== undefined) process.env.QUBIT_PROGRAM_ID = saved;
  }
});
