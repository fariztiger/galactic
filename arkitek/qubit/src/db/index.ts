/**
 * Database: Postgres, embedded.
 *
 * PGlite is real Postgres compiled to WebAssembly — same SQL, same types,
 * no server to run. That keeps a devnet demo deployable anywhere (including a
 * serverless function) without provisioning a database, and it means the schema
 * below is plain Postgres and not a toy dialect.
 *
 * Trade-off, stated plainly: on a serverless host the data directory is
 * ephemeral unless it is mounted. For production, point `DATABASE_URL` at Neon
 * or Supabase and swap `drizzle-orm/pglite` for `drizzle-orm/node-postgres`;
 * the schema does not change.
 */

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema";

const dataDir = process.env.PGLITE_DIR ?? (process.env.VERCEL ? "memory://" : ".pglite");

const globalForDb = globalThis as unknown as {
  __qubitClient?: PGlite;
  __qubitReady?: Promise<void>;
};

export const client = globalForDb.__qubitClient ?? new PGlite(dataDir);
if (!globalForDb.__qubitClient) globalForDb.__qubitClient = client;

export const db = drizzle(client, { schema });

const DDL = `
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  password_hash text,
  is_demo boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists users_email_key on users (email);

create table if not exists sessions (
  token text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  address text not null,
  type text not null default 'standard',
  cluster text not null default 'devnet',
  pq_scheme text not null default 'falcon-512',
  pq_public_key text not null,
  mnemonic_sealed text not null,
  ed_seed_sealed text not null,
  pq_secret_sealed text not null,
  created_at timestamptz not null default now()
);
create index if not exists wallets_user_idx on wallets (user_id);
create unique index if not exists wallets_address_key on wallets (address);

create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  wallet_id uuid not null references wallets(id) on delete cascade,
  recipient text not null,
  lamports integer not null,
  status text not null default 'pending',
  chain_signature text,
  chain_slot integer,
  pq_scheme text not null,
  pq_signature text not null,
  anchor_digest text,
  claim jsonb not null,
  error text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index if not exists transactions_user_idx on transactions (user_id);
create index if not exists transactions_wallet_idx on transactions (wallet_id);

-- Phase 4a: the attestation anchor. Added separately so existing databases upgrade.
alter table transactions add column if not exists anchor_digest text;
`;

/** Idempotent schema bootstrap. Awaited by every route before it touches `db`. */
export function ready(): Promise<void> {
  if (!globalForDb.__qubitReady) {
    globalForDb.__qubitReady = client.exec(DDL).then(() => undefined);
  }
  return globalForDb.__qubitReady;
}
