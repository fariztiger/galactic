/**
 * The Solana side.
 *
 * Everything that touches the network lives here, behind five functions, so the
 * rest of the app never imports a web3 object. Balances are read from the chain
 * — never from a database column — and a spend is a real transaction: built,
 * signed with the wallet's Ed25519 seed, submitted, and confirmed.
 *
 * The RPC endoint is configurable and every call carries a timeout, because a
 * wallet that hangs on a dead RPC is worse than one that says "unreachable".
 */

import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  type Commitment,
} from "@solana/web3.js";
import { fromBase64 } from "./bytes";
import { decodeRecord, isConfigured as registryConfigured, programId, recordAddress, recordInstruction } from "./registry";

/** Read at call time, not at import time: a deploy can change the network without a rebuild. */
export const cluster = (): string => process.env.SOLANA_CLUSTER ?? "devnet";
export const rpcUrl = (): string => process.env.SOLANA_RPC_URL ?? `https://api.${cluster()}.solana.com`;
const timeoutMs = (): number => Number(process.env.SOLANA_TIMEOUT_MS ?? 5000);
const commitment = (): Commitment => (process.env.SOLANA_COMMITMENT === "finalized" ? "finalized" : "confirmed");

/** Thrown when the network is unreachable, as opposed to a transaction failing. */
export class RpcUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RpcUnavailable";
  }
}

/** fetch with a hard deadline, so a black-holed RPC returns rather than hangs. */
const fetchWithTimeout: typeof fetch = async (input, init) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs());
  try {
    return await fetch(input as RequestInfo, { ...init, signal: controller.signal });
  } catch (error) {
    const reason = error instanceof Error && error.name === "AbortError" ? `timed out after ${timeoutMs()}ms` : String(error);
    throw new RpcUnavailable(`RPC ${rpcUrl()} unreachable: ${reason}`);
  } finally {
    clearTimeout(timer);
  }
};

const cache = new Map<string, Connection>();

export function connection(): Connection {
  const url = rpcUrl();
  const existing = cache.get(url);
  if (existing) return existing;
  const created = new Connection(url, { commitment: commitment(), fetch: fetchWithTimeout });
  cache.set(url, created);
  return created;
}


const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Confirm by polling `getSignatureStatuses` rather than subscribing.
 *
 * WebSockets do not survive a serverless request, and a subscription that
 * silently reconnects forever is worse than a poll with a deadline. This also
 * lets the same code path run against a plain JSON-RPC stub in tests.
 */
async function confirmByPolling(conn: Connection, signature: string, lastValidBlockHeight: number): Promise<number | null> {
  const deadline = Date.now() + Number(process.env.SOLANA_CONFIRM_TIMEOUT_MS ?? 20_000);
  while (Date.now() < deadline) {
    const { value } = await conn.getSignatureStatuses([signature], { searchTransactionHistory: false });
    const status = value[0];
    if (status?.err) throw new Error(`transaction failed on-chain: ${JSON.stringify(status.err)}`);
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) return status.slot ?? null;
    const height = await conn.getBlockHeight(commitment());
    if (height > lastValidBlockHeight) throw new Error("transaction expired before it was confirmed (blockhash too old)");
    await sleep(400);
  }
  throw new Error("timed out waiting for confirmation");
}

export interface ChainStatus {
  cluster: string;
  rpcUrl: string;
  reachable: boolean;
  slot: number | null;
  latencyMs: number | null;
  error: string | null;
}

export async function chainStatus(): Promise<ChainStatus> {
  const started = Date.now();
  try {
    const slot = await connection().getSlot();
    return { cluster: cluster(), rpcUrl: rpcUrl(), reachable: true, slot, latencyMs: Date.now() - started, error: null };
  } catch (error) {
    return {
      cluster: cluster(),
      rpcUrl: rpcUrl(),
      reachable: false,
      slot: null,
      latencyMs: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Live balance in lamports. Returns null when the RPC cannot be reached. */
export async function balanceOf(address: string): Promise<number | null> {
  try {
    return await connection().getBalance(new PublicKey(address), commitment());
  } catch (error) {
    if (error instanceof RpcUnavailable) return null;
    // A malformed or unfunded address is not an outage: treat it as zero.
    if (error instanceof Error && /Invalid public key|not a valid/i.test(error.message)) return 0;
    return null;
  }
}

/**
 * The digest is anchored by our own program (see `./registry`), not an SPL memo.
 *
 * Phase 4a used a memo because no program existed yet. A memo is bytes in a
 * transaction: it cannot enforce a nonce, cannot stop a replay, and leaves no
 * account behind. The registry program does all three, and the signature that
 * authorises the spend is what signs the instruction, so the attestation is
 * attributable to the wallet rather than merely co-located with it.
 */
export interface Attestation {
  /** sha256 of the canonical claim, 64 hex chars. */
  digest: string;
  /** falcon-512 | ml-dsa-44 */
  scheme: string;
  /** sha256 of the post-quantum public key, 64 hex chars. */
  pqKeyHash: string;
}

export interface SendResult {
  signature: string;
  slot: number | null;
  explorerUrl: string;
}

/**
 * Build, sign and submit a SOL transfer.
 *
 * The seed is the wallet's Ed25519 seed (32 bytes). This is the only place a
 * private key is used, and it never leaves this function.
 */
export async function sendSol(input: { seed: Uint8Array; to: string; lamports: number; attestation?: Attestation }): Promise<SendResult> {
  const from = Keypair.fromSeed(input.seed);
  let recipient: PublicKey;
  try {
    recipient = new PublicKey(input.to);
  } catch {
    throw new Error(`"${input.to}" is not a valid Solana address`);
  }
  if (!Number.isInteger(input.lamports) || input.lamports <= 0) throw new Error("amount must be a positive whole number of lamports");

  const conn = connection();
  try {
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash(commitment());
    const transaction = new Transaction({ feePayer: from.publicKey, recentBlockhash: blockhash }).add(
      SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: recipient, lamports: input.lamports }),
    );
    if (input.attestation) {
      if (!registryConfigured()) throw new Error("the QuBit registry program id is not configured, so the attestation cannot be anchored");
      // The program enforces a strictly increasing nonce: read the record to
      // learn where we are, and continue from there. A missing account means
      // this wallet has never been anchored, and a new record starts at 1.
      const account = await conn.getAccountInfo(recordAddress(from.publicKey), commitment());
      const existing = account ? decodeRecord(new Uint8Array(account.data)) : null;
      const nonce = existing ? existing.nonce + 1 : 1;
      transaction.add(recordInstruction({ authority: from.publicKey, nonce, ...input.attestation }));
    }
    transaction.sign(from);
    const raw = transaction.serialize();
    const signature = await conn.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 3 });
    const slot = await confirmByPolling(conn, signature, lastValidBlockHeight);
    return { signature, slot, explorerUrl: explorerUrl(signature) };
  } catch (error) {
    if (error instanceof RpcUnavailable) throw error;
    if (error instanceof Error && /unreachable|ECONNREFUSED|ENOTFOUND|fetch failed|timed out/i.test(error.message)) {
      throw new RpcUnavailable(`RPC ${rpcUrl()} unreachable: ${error.message}`);
    }
    throw error;
  }
}

/** Devnet only: ask the faucet for SOL so a fresh wallet can be tried immediately. */
export async function requestAirdrop(address: string, sol = 1): Promise<SendResult> {
  if (cluster() === "mainnet-beta") throw new Error("airdrops are devnet-only");
  const conn = connection();
  try {
    const signature = await conn.requestAirdrop(new PublicKey(address), Math.round(sol * LAMPORTS_PER_SOL));
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash(commitment());
    const slot = await confirmByPolling(conn, signature, lastValidBlockHeight);
    return { signature, slot, explorerUrl: explorerUrl(signature) };
  } catch (error) {
    if (error instanceof RpcUnavailable) throw error;
    if (error instanceof Error && /unreachable|ECONNREFUSED|ENOTFOUND|fetch failed|timed out|429/i.test(error.message)) {
      throw new RpcUnavailable(`faucet unreachable: ${error.message}`);
    }
    throw error;
  }
}

const explorerCluster = () => (cluster() === "mainnet-beta" ? "mainnet" : cluster());

export const explorerUrl = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=${explorerCluster()}`;

export const addressExplorerUrl = (address: string) =>
  `https://explorer.solana.com/address/${address}?cluster=${explorerCluster()}`;

export const lamportsToSol = (lamports: number) => lamports / LAMPORTS_PER_SOL;
export const solToLamports = (sol: number) => Math.round(sol * LAMPORTS_PER_SOL);

export interface AnchorOnChain {
  /** the transaction exists on this cluster */
  found: boolean;
  /** the digest the cluster holds in the registry record, 64 hex chars */
  digest: string | null;
  nonce: number | null;
  authority: string | null;
  slot: number | null;
  error: string | null;
}

/**
 * Ask the cluster what it recorded, by reading the registry record itself.
 *
 * This is stronger than Phase 4a's memo read-back: a memo could only prove that
 * some bytes appeared in some transaction. Here the transaction must invoke the
 * registry program, and the digest is then read out of the record account the
 * program owns — the same account an explorer shows, and the same one a third
 * party would inspect without trusting this database.
 */
export async function readAnchor(signature: string): Promise<AnchorOnChain> {
  const empty = (error: string): AnchorOnChain => ({ found: false, digest: null, nonce: null, authority: null, slot: null, error });
  if (!registryConfigured()) return empty("the QuBit registry program id is not configured");
  let program: string;
  try {
    program = programId().toBase58();
  } catch (error) {
    return empty(error instanceof Error ? error.message : String(error));
  }

  // A raw JSON-RPC call rather than web3's getTransaction: jsonParsed hands us
  // the invoked program ids and account list without versioned-message work.
  try {
    const response = await fetchWithTimeout(rpcUrl(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: [signature, { encoding: "jsonParsed", commitment: commitment(), maxSupportedTransactionVersion: 0 }],
      }),
    });
    const payload = (await response.json()) as {
      result?: {
        slot?: number;
        meta?: { err?: unknown } | null;
        transaction?: {
          message?: {
            accountKeys?: ({ pubkey?: string } | string)[];
            instructions?: { program?: string; programId?: string; accounts?: (string | { pubkey?: string })[] }[];
          };
        };
      };
      error?: { message?: string };
    };
    if (payload.error) return empty(payload.error.message ?? "RPC error");
    const result = payload.result;
    if (!result) return empty("transaction not found on this cluster");

    const instructions = result.transaction?.message?.instructions ?? [];
    const instruction = instructions.find((candidate) => (candidate.programId ?? candidate.program) === program);
    const slot = result.slot ?? null;
    if (!instruction) return { found: true, digest: null, nonce: null, authority: null, slot, error: "this transaction does not invoke the QuBit registry program" };

    const accounts = instruction.accounts ?? [];
    const asAddress = (entry: string | { pubkey?: string } | undefined) =>
      typeof entry === "string" ? entry : entry?.pubkey ?? null;
    const feePayer = asAddress(result.transaction?.message?.accountKeys?.[0]);
    const authority = asAddress(accounts[1]) ?? feePayer;
    if (!authority) return { found: true, digest: null, nonce: null, authority: null, slot, error: "cannot identify the authority from the transaction" };

    const record = await connection().getAccountInfo(recordAddress(authority), commitment());
    if (!record) return { found: true, digest: null, nonce: null, authority, slot, error: "the transaction is on-chain but the record account does not exist" };
    const decoded = decodeRecord(new Uint8Array(record.data));
    if (!decoded) return { found: true, digest: null, nonce: null, authority, slot, error: "that account is not a QuBit record" };

    return { found: true, digest: decoded.digest, nonce: decoded.nonce, authority: decoded.authority, slot, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return empty(/unreachable|fetch failed|timed out/i.test(message) ? `RPC unreachable: ${message}` : message);
  }
}
