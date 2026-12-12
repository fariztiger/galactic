/**
 * Program Metadata Program (PMP) — enough of it to publish a name and a logo.
 *
 * The CLI could do this, but its signing path needs the upgrade authority as a
 * keypair file. This module builds the same instruction in the browser instead, so
 * Phantom can sign it and the key never leaves the extension.
 *
 * Layout taken from `@solana-program/program-metadata@0.11.0` (dist/src/index.mjs),
 * not from memory:
 *
 *   Initialize  u8 discriminator = 1
 *               seed           utf8, fixed 16 bytes (zero padded)
 *               encoding       u8: None 0, Utf8 1, Base58 2, Base64 3
 *               compression    u8: None 0, Gzip 1, Zlib 2
 *               format         u8: None 0, Json 1, Yaml 2, Toml 3
 *               dataSource     u8: Direct 0, Url 1
 *               data           remaining bytes, no length prefix
 *
 * Accounts, in the order the program expects them:
 *   metadata (w) · authority (signer) · program · programData · system
 *
 * The canonical address is ["metadata", or any seed] derived from
 * [program, paddedSeed] — the program account is part of the seeds, which is why
 * one program can only own one account per seed.
 */

import { PublicKey, SystemProgram } from "@solana/web3.js";

export const PMP_PROGRAM_ID = new PublicKey("ProgM6JCCvbYkfKqJYHePx4xxSUSqJp7rh8Lyv7nk7S");

export type Seed = "metadata" | "security" | "idl" | string;

const SEED_BYTES = 16;

function padded(seed: string): Buffer {
  const raw = Buffer.from(seed, "utf8");
  if (raw.length > SEED_BYTES) throw new Error(`seed "${seed}" is longer than ${SEED_BYTES} bytes`);
  const out = Buffer.alloc(SEED_BYTES);
  raw.copy(out);
  return out;
}

/** The address Explorer reads a program's name and logo from. */
export function canonicalAddress(program: PublicKey, seed: Seed): PublicKey {
  return PublicKey.findProgramAddressSync([program.toBuffer(), padded(seed)], PMP_PROGRAM_ID)[0];
}

/** The programdata account that sits behind an upgradeable program. */
export async function programDataAddress(
  program: PublicKey,
  fetchAccount: (address: PublicKey) => Promise<{ data: Buffer } | null>,
): Promise<PublicKey> {
  const account = await fetchAccount(program);
  if (!account) throw new Error("program account not found");
  // loader-v3 program account: u32 tag, then the programdata address
  if (account.data.length < 36) throw new Error("program account is not a loader-v3 upgradeable program");
  return new PublicKey(account.data.subarray(4, 36));
}

export interface MetadataDocument {
  name: string;
  logo?: string;
  description?: string;
  [key: string]: unknown;
}

/** Instruction data for `Initialize` with an inline (direct) JSON document. */
export function initializeData(json: string, seed: Seed = "metadata"): Buffer {
  const head = Buffer.alloc(1 + SEED_BYTES + 4);
  head.writeUInt8(1, 0); // Initialize
  padded(seed).copy(head, 1);
  head.writeUInt8(1, 1 + SEED_BYTES); // encoding: Utf8
  head.writeUInt8(0, 2 + SEED_BYTES); // compression: none
  head.writeUInt8(1, 3 + SEED_BYTES); // format: Json
  head.writeUInt8(0, 4 + SEED_BYTES); // dataSource: Direct
  return Buffer.concat([head, Buffer.from(json, "utf8")]);
}

export interface InitializeAccounts {
  program: PublicKey;
  programData: PublicKey;
  authority: PublicKey;
  seed?: Seed;
}

/** The five account metas, in the order the program reads them. */
export function initializeAccounts({ program, programData, authority, seed = "metadata" }: InitializeAccounts) {
  const metadata = canonicalAddress(program, seed);
  return {
    metadata,
    keys: [
      { pubkey: metadata, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
      { pubkey: program, isSigner: false, isWritable: false },
      { pubkey: programData, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
  };
}

/** Rough wire cost, so the UI can refuse a document that cannot fit in a transaction. */
export function estimateTransactionBytes(json: string): number {
  const data = initializeData(json);
  // signature(64) + header(3) + account keys (5 × 32) + program id (32) + lengths
  return 64 + 3 + 5 * 32 + 32 + data.length + 8;
}

export const TRANSACTION_BUDGET = 1232;
