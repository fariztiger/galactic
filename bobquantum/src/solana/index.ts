/**
 * Solana-facing helpers: wire format, account layout and size budgets.
 *
 * Nothing here talks to an RPC or builds a signed transaction. Instructions are
 * returned as bytes so that the caller keeps custody of signing and submission.
 */

export {
  ACCOUNT_HEADER_LEN,
  CODE_TO_SCHEME,
  CODE_TO_SLOT_STATUS,
  IX,
  LEGACY_TX_LIMIT,
  PROTOCOL_VERSION,
  PROGRAM_ID,
  RENT_LAMPORTS_PER_BYTE_2Y,
  SCHEME_CODES,
  SLOT_STATUS_CODES,
  V1_TX_LIMIT,
  accountSize,
  decodeAccount,
  decodeRecoverInstruction,
  decodeRegisterInstruction,
  encodeAccount,
  encodeRecoverInstruction,
  encodeRegisterInstruction,
  pqKeyHash,
  programIdBytes,
  rentExemptLamports,
  slotSize,
  type AccountRecord,
  type AccountSlot,
  type RecoverInstruction,
  type RegisterInstruction,
  type SignSchemeId,
  type SlotStatus,
} from './wire.js';

export {
  TRANSACTION_OVERHEAD,
  TX_LIMITS,
  compactU16Length,
  describeFootprint,
  footprintFor,
  recoverInstructionSize,
  registerInstructionSize,
  transactionFootprint,
  transactionSize,
  type Footprint,
  type FootprintVerdict,
} from './size.js';
