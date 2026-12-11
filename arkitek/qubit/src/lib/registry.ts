/**
 * QuBit's registry program: the on-chain half.
 *
 * Program source lives in `programs/qubit-programs`. It is native (not Anchor),
 * so there is no IDL: this file is the client side of the wire format, written
 * against the same constants the program uses.
 *
 * Phase 4a anchored the claim digest in an SPL Memo. That proved the digest
 * reached a cluster, but a memo is just bytes in a transaction — nothing stops a
 * replay, nothing records a nonce, and no account holds the attestation. This
 * module replaces it with a real instruction against a deployed program, whose
 * runtime enforces:
 *
 *   - the record is a PDA of the authority, so a wallet cannot write into
 *     another wallet's record;
 *   - the nonce is strictly increasing, so an older attestation cannot be
 *     replayed after a newer one lands;
 *   - the record is 128 bytes with an 8-byte magic, so it is a real account you
 *     can open in an explorer, not a log line.
 *
 * Instruction data (tag 0 = record_attestation):
 *
 *   ```text
 *   0      tag            0
 *   1..33  digest         sha256 of the canonical claim (32 bytes)
 *   33..41 nonce          u64 little-endian
 *   41     scheme         1 = falcon-512, 2 = ml-dsa-44
 *   42..74 pq_key_hash    sha256 of the post-quantum public key (32 bytes)
 *   ```
 *
 * Accounts: [record PDA (writable), authority (signer), system program].
 *
 * What the chain does NOT do: verify the Falcon-512 signature. See
 * docs/PHASE4.md — 255,029 CU per NTT against a 200,000 CU per-instruction
 * ceiling makes that infeasible today, and the record stores a hash of the
 * post-quantum key rather than a verdict.
 */

import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";

/**
 * The devnet deployment. Paste the id printed by the deployer here, or set
 * `QUBIT_PROGRAM_ID` in the environment. Empty means "not configured yet": the
 * app then fails with an explanation instead of sending to a wrong address.
 */
const DEPLOYED_PROGRAM_ID = "1sBU6E7BiWhj6CwbR7gXzJuLbF2iDeEMCJrA9CToSDk";

export class RegistryUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistryUnavailable";
  }
}

/**
 * Read at call time, and defensively: this module is imported by a client
 * component, where `process.env` is a build-time shim that may not exist.
 */
const configured = (): string => {
  try {
    return (typeof process !== "undefined" ? process.env?.QUBIT_PROGRAM_ID : undefined) ?? DEPLOYED_PROGRAM_ID;
  } catch {
    return DEPLOYED_PROGRAM_ID;
  }
};

export const isConfigured = (): boolean => configured().length > 0;

export function programId(): PublicKey {
  const value = configured();
  if (!value) {
    throw new RegistryUnavailable(
      "the QuBit registry program id is not configured: set SOLANA/QUBIT_PROGRAM_ID or paste the deployed id into src/lib/registry.ts",
    );
  }
  try {
    return new PublicKey(value);
  } catch {
    throw new RegistryUnavailable(`"${value}" is not a valid Solana program id`);
  }
}

export const SEED_PREFIX = "qubit";
export const MAGIC = "qubitv1\0";
export const RECORD_LEN = 128;
export const TAG_RECORD = 0;

const SCHEMES: Record<string, number> = { "falcon-512": 1, "ml-dsa-44": 2 };
const SCHEME_NAMES: Record<number, string> = { 1: "falcon-512", 2: "ml-dsa-44" };

export function schemeCode(scheme: string): number {
  const code = SCHEMES[scheme];
  if (!code) throw new Error(`unsupported post-quantum scheme: ${scheme}`);
  return code;
}

/** The per-wallet attestation record: PDA of ["qubit", authority]. */
export function recordAddress(authority: PublicKey | string, program = programId()): PublicKey {
  const key = typeof authority === "string" ? new PublicKey(authority) : authority;
  return PublicKey.findProgramAddressSync([Buffer.from(SEED_PREFIX, "utf8"), key.toBuffer()], program)[0];
}

export interface RecordInput {
  authority: PublicKey;
  digest: string; // 64 hex chars
  nonce: number;
  scheme: string;
  pqKeyHash: string; // 64 hex chars
}

/** A `record_attestation` instruction, byte-identical to what the program parses. */
export function recordInstruction(input: RecordInput, program = programId()): TransactionInstruction {
  const digest = Buffer.from(input.digest, "hex");
  if (digest.length !== 32) throw new Error(`digest must be 32 bytes, got ${digest.length}`);
  const pqKeyHash = Buffer.from(input.pqKeyHash, "hex");
  if (pqKeyHash.length !== 32) throw new Error(`pq key hash must be 32 bytes, got ${pqKeyHash.length}`);
  if (!Number.isInteger(input.nonce) || input.nonce < 1) throw new Error("nonce must be a positive integer");

  const nonce = Buffer.alloc(8);
  nonce.writeBigUInt64LE(BigInt(input.nonce));

  const data = Buffer.concat([
    Buffer.from([TAG_RECORD]),
    digest,
    nonce,
    Buffer.from([schemeCode(input.scheme)]),
    pqKeyHash,
  ]);

  return new TransactionInstruction({
    programId: program,
    keys: [
      { pubkey: recordAddress(input.authority, program), isSigner: false, isWritable: true },
      { pubkey: input.authority, isSigner: true, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export interface RegistryRecord {
  magic: string;
  authority: string;
  pqKeyHash: string;
  digest: string;
  nonce: number;
  scheme: string;
  consumed: boolean;
  bump: number;
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

/**
 * Decode a record account. Returns null when the account is not a QuBit record
 * (wrong magic, or too short) rather than throwing — an uninitialized PDA and a
 * corrupt record are the same thing to a reader: not ours yet.
 */
export function decodeRecord(data: Uint8Array): RegistryRecord | null {
  if (data.length < RECORD_LEN) return null;
  const magic = Buffer.from(data.subarray(0, 8)).toString("utf8");
  if (magic !== MAGIC) return null;
  const nonce = Buffer.from(data.subarray(104, 112)).readBigUInt64LE(0);
  const scheme = SCHEME_NAMES[data[112]];
  if (!scheme) return null;
  return {
    magic,
    authority: new PublicKey(data.subarray(8, 40)).toBase58(),
    pqKeyHash: hex(data.subarray(40, 72)),
    digest: hex(data.subarray(72, 104)),
    nonce: Number(nonce),
    scheme,
    consumed: data[113] !== 0,
    bump: data[114],
  };
}

export const schemeName = (code: number): string | null => SCHEME_NAMES[code] ?? null;
