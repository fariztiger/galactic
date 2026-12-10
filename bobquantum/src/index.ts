/**
 * BobQuantum — the post-quantum toolkit for Solana's recovery-key era.
 *
 * Four things, one package:
 *
 *   schemes     seven PQ parameter sets behind one interface, with domain
 *               separation done per standard instead of hand-waved
 *   messages    the canonical text a user actually reads and signs
 *   solana      instruction bytes, account layout, transaction-size budgets
 *   verifier    the recovery rule set as executable checks, both modes
 *   readiness   fleet scans, stress tests, migration plans
 *   simulator   an in-memory program so wallets can be tested today
 *
 * No primitive is implemented here. Every signature comes from a maintained
 * library (@noble/post-quantum), and the value is the layer above it: wire
 * format, rules, and the evidence a reviewer can check.
 */

export * from './core/bytes.js';
export * from './schemes/index.js';
export * from './messages.js';
export * from './intent.js';
export * from './solana/index.js';
export * from './verifier/index.js';
export * from './readiness.js';
export * from './simulator.js';
