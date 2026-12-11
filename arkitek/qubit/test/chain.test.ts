/**
 * Phase 2: the network half, tested against a JSON-RPC stub I control.
 *
 * The sandbox this was written in cannot reach api.devnet.solana.com, so the
 * point here is not "devnet works" — it is that the client builds a real,
 * correctly signed Solana transaction and fails loudly when the RPC is gone.
 * The stub records what was submitted, and the test parses the wire transaction
 * to prove the recipient, amount and fee payer are what they should be.
 */

import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { test } from "node:test";
import { PublicKey, Transaction } from "@solana/web3.js";
import { base58Encode, base58Decode } from "../src/lib/bytes";
import { authorityFromMnemonic } from "../src/lib/keys";
import { claimDigest, DOMAINS, type SpendClaim } from "../src/lib/pq";
import { MAGIC, recordAddress } from "../src/lib/registry";

const PHRASE = "legal winner thank year wave sausage worth useful legal winner thank yellow";
const { address: senderAddress, seed } = authorityFromMnemonic(PHRASE);
const recipient = authorityFromMnemonic("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about").address;

const BLOCKHASH = base58Encode(new Uint8Array(32).fill(9));
const SIGNATURE_BYTES = new Uint8Array(64).fill(3);
const SIGNATURE = base58Encode(SIGNATURE_BYTES);

const submissions: string[] = [];
/** A stand-in for the deployed registry: any valid 32-byte address will do. */
const TEST_PROGRAM = base58Encode(new Uint8Array(32).fill(7));
const SYSTEM = "11111111111111111111111111111111";
const PQ_KEY_HASH = Buffer.alloc(32, 4).toString("hex");
const RECORD_NONCE = 7;

/** A 128-byte record account exactly as the program lays it out. */
function recordData(digest: string, nonce: number): Buffer {
  const buffer = Buffer.alloc(128);
  buffer.write(MAGIC, 0, "utf8");
  new PublicKey(senderAddress).toBuffer().copy(buffer, 8);
  Buffer.from(PQ_KEY_HASH, "hex").copy(buffer, 40);
  Buffer.from(digest, "hex").copy(buffer, 72);
  buffer.writeBigUInt64LE(BigInt(nonce), 104);
  buffer[112] = 1; // falcon-512
  buffer[113] = 0; // not consumed
  buffer[114] = 255; // bump
  return buffer;
}
const ANCHORED_DIGEST = claimDigest({
  domain: DOMAINS.spend,
  cluster: "devnet",
  wallet: "7xKp9jWnR4tV2mLs8hFqB6eYdA3cUz5NwG1kHf3f9A",
  recipient: "8vRm4tNz7qW2kJ6fBa9xDc3hL5pY1sGu0eTi8nF4w2A",
  lamports: 2_500_000,
  nonce: "9f1d0c4e-0000-4000-8000-00000000000a",
  issuedAt: "2026-12-11T09:00:00.000Z",
} as SpendClaim);

async function startStub(options: { emptyRecord?: boolean } = {}) {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "[]");
    const calls = Array.isArray(body) ? body : [body];
    const answers = calls.map((call: { id: number; method: string; params?: unknown[] }) => {
      const reply = (result: unknown) => ({ jsonrpc: "2.0", id: call.id, result });
      switch (call.method) {
        case "getLatestBlockhash":
          return reply({ context: { slot: 4000 }, value: { blockhash: BLOCKHASH, lastValidBlockHeight: 5000 } });
        case "getRecentBlockhash":
          return reply({ context: { slot: 4000 }, value: { blockhash: BLOCKHASH, feeCalculator: { lamportsPerSignature: 5000 } } });
        case "getBlockHeight":
          return reply(4000);
        case "getSlot":
          return reply(4000);
        case "getVersion":
          return reply({ "solana-core": "1.18.0", "feature-set": 1 });
        case "getBalance":
          return reply({ context: { slot: 4000 }, value: 1_000_000_000 });
        case "getTransaction":
          return reply({
            slot: 4001,
            meta: { err: null, logMessages: [`Program ${TEST_PROGRAM} invoke [1]`, "Program log: qubit: recorded"] },
            transaction: {
              message: {
                accountKeys: [{ pubkey: senderAddress }],
                instructions: [
                  {
                    programId: TEST_PROGRAM,
                    accounts: [recordAddress(senderAddress).toBase58(), senderAddress, SYSTEM],
                    data: base58Encode(new Uint8Array([0])),
                  },
                ],
              },
            },
          });
        case "getAccountInfo":
          if (options.emptyRecord) return reply({ context: { slot: 4000 }, value: null });
          return reply({
            context: { slot: 4000 },
            value: {
              data: [recordData(ANCHORED_DIGEST, RECORD_NONCE).toString("base64"), "base64"],
              executable: false,
              lamports: 1_000_000,
              owner: TEST_PROGRAM,
              rentEpoch: 0,
              space: 128,
            },
          });
        case "sendTransaction": {
          const [wire] = call.params as [string, unknown];
          submissions.push(wire);
          return reply(SIGNATURE);
        }
        case "getSignatureStatuses":
          return reply({
            context: { slot: 4000 },
            value: [{ slot: 4000, confirmations: null, err: null, confirmationStatus: "confirmed" }],
          });
        case "getEpochInfo":
          return reply({ absoluteSlot: 4000, blockHeight: 4000, epoch: 1, slotIndex: 10, slotsInEpoch: 432000 });
        default:
          return { jsonrpc: "2.0", id: call.id, error: { code: -32601, message: `unhandled method ${call.method}` } };
      }
    });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(Array.isArray(body) ? answers : answers[0]));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { server, url: `http://127.0.0.1:${port}` };
}

test("chain client", async (t) => {
  const stub = await startStub();
  process.env.SOLANA_RPC_URL = stub.url;
  process.env.SOLANA_CLUSTER = "devnet";
  process.env.SOLANA_TIMEOUT_MS = "3000";
  process.env.QUBIT_PROGRAM_ID = TEST_PROGRAM;
  const chain = await import("../src/lib/chain");
  t.after(() => stub.server.close());

  await t.test("reports the cluster as reachable with a slot", async () => {
    const status = await chain.chainStatus();
    assert.equal(status.reachable, true);
    assert.equal(status.slot, 4000);
    assert.equal(status.cluster, "devnet");
  });

  await t.test("reads balances straight from the RPC", async () => {
    assert.equal(await chain.balanceOf(recipient), 1_000_000_000);
  });

  await t.test("builds and signs a real transfer", async () => {
    const result = await chain.sendSol({ seed, to: recipient, lamports: 2_500_000 });
    assert.equal(result.signature, SIGNATURE);
    assert.match(result.explorerUrl, /explorer\.solana\.com\/tx\//);

    assert.ok(submissions.length >= 1);
    // The first submission carries only the transfer: no memo unless asked for.
    const wire = Transaction.from(Buffer.from(submissions[0], "base64"));
    assert.equal(wire.instructions.length, 1);
    assert.equal(wire.feePayer?.toBase58(), senderAddress);
    const instruction = wire.instructions[0];
    const data = Buffer.from(instruction.data);
    // SystemProgram.transfer: u32 kind = 2, then u64 lamports (little endian).
    assert.equal(data.readUInt32LE(0), 2);
    assert.equal(Number(data.readBigUInt64LE(4)), 2_500_000);
    assert.equal(instruction.keys[1].pubkey.toBase58(), recipient);
    assert.equal(wire.signature ? 1 : 0, 1);
    // The signature must verify against the fee payer's own key.
    assert.equal(wire.verifySignatures(), true);
  });

  await t.test("rejects a malformed recipient before touching the network", async () => {
    await assert.rejects(() => chain.sendSol({ seed, to: "not-a-real-address", lamports: 1 }), /not a valid Solana address/);
  });

  await t.test("refuses a non-positive amount", async () => {
    await assert.rejects(() => chain.sendSol({ seed, to: recipient, lamports: 0 }), /positive/);
  });

  await t.test("anchors the claim digest in the registry program", async () => {
    const digest = claimDigest({
      domain: DOMAINS.spend,
      cluster: "devnet",
      wallet: senderAddress,
      recipient,
      lamports: 1_000,
      nonce: "9f1d0c4e-0000-4000-8000-00000000000b",
      issuedAt: "2026-12-11T09:00:00.000Z",
    });
    await chain.sendSol({ seed, to: recipient, lamports: 1_000, attestation: { digest, scheme: "falcon-512", pqKeyHash: PQ_KEY_HASH } });
    const wire = Transaction.from(Buffer.from(submissions[submissions.length - 1], "base64"));
    assert.equal(wire.instructions.length, 2);

    const recordInstruction = wire.instructions[1];
    assert.equal(recordInstruction.programId.toBase58(), TEST_PROGRAM, "the second instruction is ours, not a memo");
    // accounts: [record PDA, authority (signer), system program]
    assert.equal(recordInstruction.keys[0].pubkey.toBase58(), recordAddress(senderAddress).toBase58());
    assert.equal(recordInstruction.keys[0].isWritable, true);
    assert.equal(recordInstruction.keys[1].pubkey.toBase58(), senderAddress);
    assert.equal(recordInstruction.keys[1].isSigner, true);
    assert.equal(recordInstruction.keys[2].pubkey.toBase58(), SYSTEM);

    // data: tag 0, digest, nonce (u64 LE), scheme, pq key hash
    const data = Buffer.from(recordInstruction.data);
    assert.equal(data[0], 0);
    assert.equal(data.subarray(1, 33).toString("hex"), digest);
    // The stub serves a record at nonce 7, so the next one must be 8: the
    // program rejects anything else, which is what stops a replay.
    assert.equal(Number(data.readBigUInt64LE(33)), RECORD_NONCE + 1);
    assert.equal(data[41], 1);
    assert.equal(data.subarray(42, 74).toString("hex"), PQ_KEY_HASH);
    assert.equal(wire.verifySignatures(), true);
  });

  await t.test("starts a wallet that has never been anchored at nonce 1", async () => {
    // Same path, but the record account is now absent.
    const digest = claimDigest({
      domain: DOMAINS.spend,
      cluster: "devnet",
      wallet: senderAddress,
      recipient,
      lamports: 2_000,
      nonce: "9f1d0c4e-0000-4000-8000-00000000000c",
      issuedAt: "2026-12-11T09:00:00.000Z",
    });
    const { server, url } = await startStub({ emptyRecord: true });
    const previous = process.env.SOLANA_RPC_URL;
    process.env.SOLANA_RPC_URL = url;
    try {
      await chain.sendSol({ seed, to: recipient, lamports: 2_000, attestation: { digest, scheme: "falcon-512", pqKeyHash: PQ_KEY_HASH } });
      const wire = Transaction.from(Buffer.from(submissions[submissions.length - 1], "base64"));
      assert.equal(Number(Buffer.from(wire.instructions[1].data).readBigUInt64LE(33)), 1);
    } finally {
      process.env.SOLANA_RPC_URL = previous;
      server.close();
    }
  });

  await t.test("reads the registry record back and compares it with the digest we hold", async () => {
    const anchor = await chain.readAnchor(SIGNATURE);
    assert.equal(anchor.found, true);
    assert.equal(anchor.error, null);
    assert.equal(anchor.digest, ANCHORED_DIGEST);
    assert.equal(anchor.nonce, RECORD_NONCE);
    assert.equal(anchor.authority, senderAddress);
    assert.equal(anchor.slot, 4001);
  });

  await t.test("surfaces an unreachable RPC as RpcUnavailable, not a crash", async () => {
    process.env.SOLANA_RPC_URL = "http://127.0.0.1:1";
    const status = await chain.chainStatus();
    assert.equal(status.reachable, false);
    await assert.rejects(
      () => chain.sendSol({ seed, to: recipient, lamports: 1_000 }),
      (error: unknown) => (error as Error).name === "RpcUnavailable",
    );
    assert.equal(await chain.balanceOf(recipient), null);
  });
});

test("addresses round-trip through base58", () => {
  assert.equal(base58Decode(senderAddress).length, 32);
  assert.equal(base58Encode(base58Decode(recipient)), recipient);
});
