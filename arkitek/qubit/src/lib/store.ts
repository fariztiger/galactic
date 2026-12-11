/**
 * Session, wallet and spend logic.
 *
 * The invariant this file exists to protect: a spend is only submitted after its
 * post-quantum attestation verifies against the wallet's Falcon-512 public key.
 * If verification fails, nothing is signed and nothing is sent.
 */

import { cookies } from "next/headers";
import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt } from "drizzle-orm";
import { db, ready } from "@/db";
import { sessions, transactions, users, wallets } from "@/db/schema";
import { fromBase64, toBase64 } from "./bytes";
import {
  RpcUnavailable,
  addressExplorerUrl,
  readAnchor,
  balanceOf,
  chainStatus,
  explorerUrl,
  requestAirdrop,
  sendSol,
} from "./chain";
import { attestSpend, createWalletMaterial, verifyAttestation } from "./keys";
import { claimDigest, pqKeyHash } from "./pq";
import { DOMAINS, type SchemeId } from "./pq";
import { open, seal, tokenHash, vaultKeySource } from "./vault";
import type { ChainInfo, TransactionDto, WalletDto } from "./types";

const SESSION_COOKIE = "qubit_session";
const SESSION_DAYS = 30;

export async function setSession(userId: string): Promise<void> {
  await ready();
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ token: tokenHash(token), userId, expiresAt });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function currentUser() {
  await ready();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.token, tokenHash(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return row?.user ?? null;
}

export async function logout(): Promise<void> {
  await ready();
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.token, tokenHash(token)));
  jar.delete(SESSION_COOKIE);
}

/** Every visitor gets a workspace so the devnet demo has something to show. */
export async function ensureUser() {
  const existing = await currentUser();
  if (existing) return existing;
  await ready();
  const [user] = await db
    .insert(users)
    .values({ name: "Guest workspace", email: `guest-${randomUUID()}@qubit.demo`, isDemo: true })
    .returning();
  await setSession(user.id);
  return user;
}

export async function listWallets(userId: string): Promise<Omit<WalletDto, "balanceLamports">[]> {
  await ready();
  const rows = await db.select().from(wallets).where(eq(wallets.userId, userId)).orderBy(wallets.createdAt);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    address: row.address,
    type: row.type,
    cluster: row.cluster,
    pqScheme: row.pqScheme as SchemeId,
    pqPublicKey: row.pqPublicKey,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function createWallet(input: { userId: string; name: string; scheme?: SchemeId; type?: string }) {
  await ready();
  const name = input.name.trim();
  if (!name || name.length > 40) throw new Error("Wallet name must be 1–40 characters.");
  const scheme: SchemeId = input.scheme ?? "falcon-512";
  const material = createWalletMaterial(scheme);
  const cluster = process.env.SOLANA_CLUSTER ?? "devnet";
  const [row] = await db
    .insert(wallets)
    .values({
      userId: input.userId,
      name,
      address: material.address,
      type: input.type ?? "standard",
      cluster,
      pqScheme: scheme,
      pqPublicKey: material.pqPublicKey,
      mnemonicSealed: seal(material.mnemonic),
      edSeedSealed: seal(material.ed25519Seed),
      pqSecretSealed: seal(material.pqSecretKey),
    })
    .returning();
  // The phrase is returned once, at creation, and never again by an API route.
  return { wallet: row, mnemonic: material.mnemonic };
}

export async function deleteWallet(userId: string, walletId: string): Promise<void> {
  await ready();
  await db.delete(wallets).where(and(eq(wallets.id, walletId), eq(wallets.userId, userId)));
}

export interface SpendInput {
  userId: string;
  walletId: string;
  recipient: string;
  lamports: number;
}

/**
 * Attest -> persist -> submit. The order matters: the attestation row exists
 * before the network is touched, so a spend is never lost to an RPC timeout.
 */
export async function spend(input: SpendInput) {
  await ready();
  const [wallet] = await db
    .select()
    .from(wallets)
    .where(and(eq(wallets.id, input.walletId), eq(wallets.userId, input.userId)))
    .limit(1);
  if (!wallet) throw new Error("Wallet not found.");
  if (!Number.isInteger(input.lamports) || input.lamports <= 0) throw new Error("Enter an amount greater than zero.");
  if (!input.recipient?.trim()) throw new Error("Enter a recipient address.");

  const scheme = wallet.pqScheme as SchemeId;
  const claim = {
    domain: DOMAINS.spend,
    cluster: wallet.cluster,
    wallet: wallet.address,
    recipient: input.recipient.trim(),
    lamports: input.lamports,
    nonce: randomUUID(),
    issuedAt: new Date().toISOString(),
  };

  const attestation = attestSpend(claim, scheme, open(wallet.pqSecretSealed));
  // Nothing is sent unless the signature we just produced verifies.
  if (!verifyAttestation(claim, attestation.signature, wallet.pqPublicKey, scheme)) {
    throw new Error("Post-quantum attestation failed self-verification; spend aborted.");
  }

  const [row] = await db
    .insert(transactions)
    .values({
      userId: input.userId,
      walletId: wallet.id,
      recipient: claim.recipient,
      lamports: claim.lamports,
      status: "pending",
      pqScheme: scheme,
      pqSignature: attestation.signature,
      anchorDigest: claimDigest(claim),
      claim,
    })
    .returning();

  return submit(row.id, input.userId);
}

/** Submit (or retry) the on-chain half of a spend that is already attested. */
export async function submit(transactionId: string, userId: string) {
  await ready();
  const [row] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), eq(transactions.userId, userId)))
    .limit(1);
  if (!row) throw new Error("Transaction not found.");
  if (row.status === "confirmed") return row;
  const [wallet] = await db.select().from(wallets).where(eq(wallets.id, row.walletId)).limit(1);
  if (!wallet) throw new Error("Wallet not found.");

  try {
    const result = await sendSol({
      seed: fromBase64(open(wallet.edSeedSealed)),
      to: row.recipient,
      lamports: row.lamports,
      // Anchoring the digest in the registry program is what makes the
      // attestation checkable by anyone, without trusting this database. The
      // program enforces the nonce and refuses a replay; the Falcon signature
      // itself is verified here, off-chain (see docs/PHASE4.md).
      attestation: row.anchorDigest
        ? { digest: row.anchorDigest, scheme: row.pqScheme, pqKeyHash: pqKeyHash(wallet.pqPublicKey) }
        : undefined,
    });
    const [updated] = await db
      .update(transactions)
      .set({ status: "confirmed", chainSignature: result.signature, chainSlot: result.slot ?? null, confirmedAt: new Date(), error: null })
      .where(eq(transactions.id, row.id))
      .returning();
    return updated;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = error instanceof RpcUnavailable ? "pending" : "failed";
    const [updated] = await db.update(transactions).set({ status, error: message }).where(eq(transactions.id, row.id)).returning();
    return updated;
  }
}

/** Devnet only: top up a demo wallet so it can actually send. */
export async function airdrop(userId: string, walletId: string, sol = 1) {
  await ready();
  const [wallet] = await db
    .select()
    .from(wallets)
    .where(and(eq(wallets.id, walletId), eq(wallets.userId, userId)))
    .limit(1);
  if (!wallet) throw new Error("Wallet not found.");
  try {
    const result = await requestAirdrop(wallet.address, sol);
    return { signature: result.signature, explorerUrl: result.explorerUrl };
  } catch (error) {
    if (error instanceof RpcUnavailable) throw new Error(`Faucet unreachable: ${error.message}`);
    throw error;
  }
}

export interface AnchorCheck {
  onChain: boolean;
  match: boolean;
  /** the digest read out of the registry record, 64 hex chars */
  digest: string | null;
  expected: string | null;
  slot: number | null;
  error: string | null;
}

/**
 * Ask the cluster what it recorded, and compare it with the digest we hold.
 * "Anchored" is only true if both sides agree.
 */
export async function verifyAnchor(userId: string, transactionId: string): Promise<AnchorCheck> {
  await ready();
  const [row] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), eq(transactions.userId, userId)))
    .limit(1);
  if (!row) throw new Error("Transaction not found.");
  const expected = row.anchorDigest ?? null;
  if (!row.chainSignature) {
    return { onChain: false, match: false, digest: null, expected, slot: null, error: "not submitted yet" };
  }
  const anchor = await readAnchor(row.chainSignature);
  return {
    onChain: anchor.found,
    // Both sides must agree: the digest we hold, and the digest the program's
    // record actually contains.
    match: Boolean(expected && anchor.digest === expected),
    digest: anchor.digest,
    expected,
    slot: anchor.slot,
    error: anchor.error,
  };
}

export async function getChain(): Promise<ChainInfo> {
  return chainStatus();
}

export interface SerializeOptions {
  verify?: boolean;
}

async function serializeTransactions(
  userId: string,
  walletNames: Map<string, string>,
): Promise<TransactionDto[]> {
  await ready();
  const rows = await db
    .select()
    .from(transactions)
    .where(eq(transactions.userId, userId))
    .orderBy(desc(transactions.createdAt))
    .limit(40);
  const publicKeys = new Map(
    (await db.select({ id: wallets.id, pqPublicKey: wallets.pqPublicKey, pqScheme: wallets.pqScheme }).from(wallets).where(eq(wallets.userId, userId))).map(
      (w) => [w.id, w],
    ),
  );
  return rows.map((row) => {
    const key = publicKeys.get(row.walletId);
    const valid = key
      ? verifyAttestation(row.claim, row.pqSignature, key.pqPublicKey, (row.pqScheme as SchemeId) ?? "falcon-512")
      : false;
    return {
      id: row.id,
      walletId: row.walletId,
      walletName: walletNames.get(row.walletId) ?? "Wallet",
      recipient: row.recipient,
      lamports: row.lamports,
      status: row.status as TransactionDto["status"],
      chainSignature: row.chainSignature,
      chainSlot: row.chainSlot,
      pqScheme: row.pqScheme as SchemeId,
      pqSignature: row.pqSignature,
      anchorDigest: row.anchorDigest,
      attestationValid: valid,
      claim: { domain: row.claim.domain, issuedAt: row.claim.issuedAt, nonce: row.claim.nonce },
      error: row.error,
      createdAt: row.createdAt.toISOString(),
      confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    };
  });
}

export async function getWorkspace(userId: string, user: { id: string; name: string; email: string; isDemo: boolean }) {
  const [base, chain] = await Promise.all([listWallets(userId), getChain()]);
  const balances = await Promise.all(base.map((wallet) => balanceOf(wallet.address)));
  const serializedWallets: WalletDto[] = base.map((wallet, i) => ({ ...wallet, balanceLamports: balances[i] ?? null }));
  const names = new Map(serializedWallets.map((w) => [w.id, w.name]));
  return {
    user: { id: user.id, name: user.name, email: user.isDemo ? "guest@qubit.demo" : user.email, isDemo: user.isDemo },
    wallets: serializedWallets,
    transactions: await serializeTransactions(userId, names),
    chain,
    env: { vaultKey: vaultKeySource(), cluster: chain.cluster },
  };
}

export const links = { explorerUrl, addressExplorerUrl };

export function decodeSeed(sealed: string): Uint8Array {
  return fromBase64(open(sealed));
}

export function encodeSeed(seed: Uint8Array): string {
  return seal(toBase64(seed));
}
