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
export async function sendSol(input: { seed: Uint8Array; to: string; lamports: number }): Promise<SendResult> {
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
