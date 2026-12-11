import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { SpendClaim } from "@/lib/pq";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  passwordHash: text("password_hash"),
  isDemo: boolean("is_demo").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("users_email_key").on(table.email)]);

export const sessions = pgTable("sessions", {
  token: text("token").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [index("sessions_user_idx").on(table.userId)]);

export const wallets = pgTable("wallets", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Real base58 Solana address, derived from the Ed25519 key. */
  address: text("address").notNull(),
  type: text("type").notNull().default("standard"),
  cluster: text("cluster").notNull().default("devnet"),
  /** Post-quantum witness key. */
  pqScheme: text("pq_scheme").notNull().default("falcon-512"),
  pqPublicKey: text("pq_public_key").notNull(),
  /** Sealed with AES-256-GCM (see lib/vault.ts). */
  mnemonicSealed: text("mnemonic_sealed").notNull(),
  edSeedSealed: text("ed_seed_sealed").notNull(),
  pqSecretSealed: text("pq_secret_sealed").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("wallets_user_idx").on(table.userId), uniqueIndex("wallets_address_key").on(table.address)]);

export const transactions = pgTable("transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  walletId: uuid("wallet_id").notNull().references(() => wallets.id, { onDelete: "cascade" }),
  recipient: text("recipient").notNull(),
  lamports: integer("lamports").notNull(),
  /** pending | confirmed | failed */
  status: text("status").notNull().default("pending"),
  chainSignature: text("chain_signature"),
  chainSlot: integer("chain_slot"),
  pqScheme: text("pq_scheme").notNull(),
  pqSignature: text("pq_signature").notNull(),
  /** sha256 of the canonical claim, written into the registry program's record account. */
  anchorDigest: text("anchor_digest"),
  claim: jsonb("claim").$type<SpendClaim>().notNull(),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
}, (table) => [index("transactions_user_idx").on(table.userId), index("transactions_wallet_idx").on(table.walletId)]);
