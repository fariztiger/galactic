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
import { Transaction } from "@solana/web3.js";
import { base58Encode, base58Decode } from "../src/lib/bytes";
import { authorityFromMnemonic } from "../src/lib/keys";

const PHRASE = "legal winner thank year wave sausage worth useful legal winner thank yellow";
const { address: senderAddress, seed } = authorityFromMnemonic(PHRASE);
const recipient = authorityFromMnemonic("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about").address;

const BLOCKHASH = base58Encode(new Uint8Array(32).fill(9));
const SIGNATURE_BYTES = new Uint8Array(64).fill(3);
const SIGNATURE = base58Encode(SIGNATURE_BYTES);

const submissions: string[] = [];

async function startStub() {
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

    assert.equal(submissions.length, 1);
    const wire = Transaction.from(Buffer.from(submissions[0], "base64"));
    assert.equal(wire.feePayer?.toBase58(), senderAddress);
    assert.equal(wire.instructions.length, 1);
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
