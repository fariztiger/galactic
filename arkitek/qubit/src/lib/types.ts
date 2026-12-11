/** Shapes shared by the API routes and the UI. Kept free of node imports. */
import type { SchemeId } from "./pq";

export interface ChainInfo {
  cluster: string;
  rpcUrl: string;
  reachable: boolean;
  slot: number | null;
  latencyMs: number | null;
  error: string | null;
}

export interface WalletDto {
  id: string;
  name: string;
  address: string;
  type: string;
  cluster: string;
  pqScheme: SchemeId;
  pqPublicKey: string;
  /** Live from the RPC. null means "chain unreachable", not zero. */
  balanceLamports: number | null;
  createdAt: string;
}

export interface TransactionDto {
  id: string;
  walletId: string;
  walletName: string;
  recipient: string;
  lamports: number;
  status: "pending" | "confirmed" | "failed";
  chainSignature: string | null;
  chainSlot: number | null;
  pqScheme: SchemeId;
  pqSignature: string;
  /** sha256 of the canonical claim, anchored in the registry program. */
  anchorDigest: string | null;
  attestationValid: boolean;
  claim: { domain: string; issuedAt: string; nonce: string };
  error: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export interface WorkspaceDto {
  user: { id: string; name: string; email: string; isDemo: boolean };
  wallets: WalletDto[];
  transactions: TransactionDto[];
  chain: ChainInfo;
  env: { vaultKey: "env" | "development"; cluster: string };
}

export const short = (value: string, head = 4, tail = 4) =>
  value.length <= head + tail ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;

export const sol = (lamports: number | null) =>
  lamports === null ? "—" : (lamports / 1_000_000_000).toFixed(lamports > 0 && lamports < 10_000_000 ? 6 : 4);

export const relativeTime = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(iso).toLocaleDateString();
};
