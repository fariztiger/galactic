/**
 * Application state.
 *
 * Everything sensitive lives in this browser only: the authority seed and the
 * PQ secret keys are kept in localStorage under `lifeline.v1`. That is
 * acceptable for a rehearsal tool and unacceptable for production, and the UI
 * says so on every screen that shows a key. A shipping wallet would hold these
 * in the OS keystore or on a hardware device.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  base58Encode,
  bytesToHex,
  fromBase64,
  toBase64,
  utf8,
} from './bytes';
import {
  CLUSTER,
  encodeRecoverIx,
  encodeRegisterIx,
  footprint,
  pqKeyHash,
  recoverMessage,
  registerMessage,
  type Footprint,
} from './protocol';
import {
  SCHEMES,
  type PqSchemeId,
  type SchemeHealth,
  type SignSchemeId,
  pqKeygen,
  pqSign,
} from './schemes';
import {
  DEFAULT_NETWORK,
  verifyRecovery,
  verifyRegistration,
  type Check,
  type Network,
  type SlotRecord,
  type VerificationReport,
} from './registry';
import {
  authorityFromMnemonic,
  ed25519Sign,
  generateMnemonic,
} from './wallet';

export interface LogEvent {
  id: string;
  at: number;
  kind: 'register' | 'recover' | 'network' | 'reject' | 'info';
  title: string;
  detail: string;
  ok: boolean;
}

export interface Receipt {
  authority: string;
  message: string;
  ed25519SignatureB64: string;
  pqSignatureB64: string;
  instructionBytes: number;
  transactionBytes: number;
  footprint: Footprint;
  at: number;
}

export interface StoredSlot extends SlotRecord {
  id: string;
  publicKeyB64: string;
  secretKeyB64: string;
  receipt: Receipt;
  timings: { keygenMs: number; signMs: number; verifyMs: number };
  signatureBytes: number;
}

export interface RecoveryRecord {
  id: string;
  at: number;
  from: string;
  to: string;
  scheme: PqSchemeId;
  mode: 'guarded' | 'emergency';
  ok: boolean;
  reason: string;
  transactionBytes: number;
  checks: Check[];
  newPhrase?: string;
}

export interface VaultState {
  /** Stable identity: the authority the account was opened with. */
  accountId: string;
  /** Current signing authority; changes after a successful recovery. */
  authority: string;
  authoritySecretB64: string;
  /** Genesis phrase. Recovery mints a new one for the new authority. */
  mnemonic: string;
  retiredAuthorities: string[];
  slots: StoredSlot[];
  usedNonces: string[];
  network: Network;
  events: LogEvent[];
  recoveries: RecoveryRecord[];
}

const STORAGE_KEY = 'lifeline.vault.v1';
const INTENT_TTL_SECONDS = 600;

let counter = 0;
const nextId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function makeEvent(
  kind: LogEvent['kind'],
  title: string,
  detail: string,
  ok = true,
): LogEvent {
  return { id: nextId('ev'), at: Date.now(), kind, title, detail, ok };
}

export function createVault(phrase?: string): VaultState {
  const mnemonic = phrase ?? generateMnemonic(24);
  const authority = authorityFromMnemonic(mnemonic);
  return {
    accountId: authority.address,
    authority: authority.address,
    authoritySecretB64: toBase64(authority.secretSeed),
    mnemonic,
    retiredAuthorities: [],
    slots: [],
    usedNonces: [],
    network: structuredClone(DEFAULT_NETWORK),
    events: [
      makeEvent(
        'info',
        'Vault created',
        `Authority ${authority.address} opened on ${CLUSTER}. No recovery keys registered yet — quantum exposure is total.`,
        true,
      ),
    ],
    recoveries: [],
  };
}

function loadVault(): VaultState {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return createVault();
    const parsed = JSON.parse(raw) as VaultState;
    if (!parsed?.accountId || !Array.isArray(parsed.slots)) return createVault();
    // Rehydrate network so a stale/partial object cannot break the UI.
    parsed.network = { ...structuredClone(DEFAULT_NETWORK), ...parsed.network };
    return parsed;
  } catch {
    return createVault();
  }
}

export interface RegisterOutcome {
  report: VerificationReport;
  slot?: StoredSlot;
}

export interface RecoveryOutcome {
  report: VerificationReport;
  record: RecoveryRecord;
  newPhrase?: string;
  newAuthority?: string;
  committed: boolean;
}

interface LifelineContextValue {
  vault: VaultState;
  reset: (phrase?: string) => void;
  register: (scheme: PqSchemeId) => Promise<RegisterOutcome>;
  recheck: (slotId: string) => Promise<VerificationReport | null>;
  recover: (slotId: string, reason: string) => Promise<RecoveryOutcome>;
  setHealth: (scheme: SignSchemeId, health: SchemeHealth) => void;
  classicalTransferAttempt: () => { ok: boolean; detail: string; message: string };
  clearEvents: () => void;
}

const LifelineContext = createContext<LifelineContextValue | null>(null);

export function LifelineProvider({ children }: { children: ReactNode }) {
  const [vault, setVault] = useState<VaultState>(() => loadVault());
  // Actions read the latest committed state without re-binding on every render.
  const vaultRef = useRef(vault);
  useEffect(() => {
    vaultRef.current = vault;
  }, [vault]);

  useEffect(() => {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(vault));
    } catch {
      /* private mode / quota — the session still works in memory */
    }
  }, [vault]);

  const log = useCallback((event: LogEvent) => {
    setVault((prev) => ({ ...prev, events: [event, ...prev.events].slice(0, 120) }));
  }, []);

  const reset = useCallback((phrase?: string) => {
    const next = createVault(phrase);
    setVault(next);
  }, []);

  const register = useCallback(
    async (scheme: PqSchemeId): Promise<RegisterOutcome> => {
      const current = vaultRef.current;
      const spec = SCHEMES[scheme];

      const keys = await pqKeygen(scheme);
      const issuedAt = nowSeconds();
      const expiresAt = issuedAt + INTENT_TTL_SECONDS;
      const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));

      const message = registerMessage({
        authority: current.authority,
        scheme,
        publicKey: keys.publicKey,
        nonce,
        issuedAt,
        expiresAt,
      });

      const edSig = ed25519Sign(
        fromBase64(current.authoritySecretB64),
        message,
      );
      const pq = await pqSign(scheme, utf8(message), keys.secretKey);

      const report = verifyRegistration({
        network: current.network,
        authority: current.authority,
        message,
        scheme,
        publicKey: keys.publicKey,
        ed25519Signature: edSig,
        pqSignature: pq.signature,
        nonce,
        issuedAt,
        expiresAt,
        existingSlots: current.slots,
        now: nowSeconds(),
      });

      const ixBytes = encodeRegisterIx({
        scheme,
        publicKey: keys.publicKey,
        signature: pq.signature,
        nonce,
        issuedAt,
        expiresAt,
      });
      const fp = footprint(ixBytes.length);

      if (!report.ok) {
        log(
          makeEvent(
            'reject',
            `Registration rejected: ${spec.name}`,
            report.failed.join(' · '),
            false,
          ),
        );
        return { report };
      }

      const slot: StoredSlot = {
        id: nextId('slot'),
        scheme,
        status: 'active',
        publicKeyB58: base58Encode(keys.publicKey),
        keyHash: pqKeyHash(keys.publicKey),
        nonce,
        registeredAt: issuedAt,
        lastUsedAt: 0,
        publicKeyB64: toBase64(keys.publicKey),
        secretKeyB64: toBase64(keys.secretKey),
        signatureBytes: pq.signature.length,
        timings: {
          keygenMs: keys.ms,
          signMs: pq.ms,
          verifyMs: 0,
        },
        receipt: {
          authority: current.authority,
          message,
          ed25519SignatureB64: toBase64(edSig),
          pqSignatureB64: toBase64(pq.signature),
          instructionBytes: ixBytes.length,
          transactionBytes: fp.transaction,
          footprint: fp,
          at: Date.now(),
        },
      };

      setVault((prev) => ({
        ...prev,
        slots: [...prev.slots, slot],
        events: [
          makeEvent(
            'register',
            `Recovery slot armed: ${spec.name}`,
            `Dual-signed (Ed25519 + ${spec.shortName}). Proof of possession verified. Transaction ${fp.transaction} B — ${describeFootprint(fp)}.`,
            true,
          ),
          ...prev.events,
        ].slice(0, 120),
      }));

      return { report, slot };
    },
    [log],
  );

  const recheck = useCallback(async (slotId: string) => {
    const current = vaultRef.current;
    const slot = current.slots.find((s) => s.id === slotId);
    if (!slot) return null;
    return verifyRegistration({
      network: current.network,
      authority: slot.receipt.authority,
      message: slot.receipt.message,
      scheme: slot.scheme,
      publicKey: fromBase64(slot.publicKeyB64),
      ed25519Signature: fromBase64(slot.receipt.ed25519SignatureB64),
      pqSignature: fromBase64(slot.receipt.pqSignatureB64),
      nonce: slot.nonce,
      issuedAt: slot.registeredAt,
      expiresAt: slot.registeredAt + INTENT_TTL_SECONDS,
      existingSlots: current.slots.filter((s) => s.id !== slotId),
      // Re-checks must not fail on freshness: they validate the cryptography.
      now: slot.registeredAt + 1,
    });
  }, []);

  const recover = useCallback(
    async (slotId: string, reason: string): Promise<RecoveryOutcome> => {
      const current = vaultRef.current;
      const slotIndex = current.slots.findIndex((s) => s.id === slotId);
      const slot = current.slots[slotIndex];

      const newPhrase = generateMnemonic(12);
      const newAuthority = authorityFromMnemonic(newPhrase);
      const issuedAt = nowSeconds();
      const expiresAt = issuedAt + INTENT_TTL_SECONDS;
      const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));

      const message = recoverMessage({
        authority: current.authority,
        newAuthority: newAuthority.address,
        scheme: slot.scheme,
        slotIndex,
        nonce,
        issuedAt,
        expiresAt,
        reason,
      });

      const emergency = current.network.health.ed25519 === 'broken';
      let edSig: Uint8Array | undefined;
      if (!emergency) {
        edSig = ed25519Sign(fromBase64(current.authoritySecretB64), message);
      }
      const pq = await pqSign(
        slot.scheme,
        utf8(message),
        fromBase64(slot.secretKeyB64),
      );

      const report = verifyRecovery({
        network: current.network,
        authority: current.authority,
        newAuthority: newAuthority.address,
        slot: slot as SlotRecord,
        slotIndex,
        message,
        pqSignature: pq.signature,
        ed25519Signature: edSig,
        nonce,
        issuedAt,
        expiresAt,
        reason,
        usedNonces: current.usedNonces,
        now: nowSeconds(),
      });

      const ixBytes = encodeRecoverIx({
        scheme: slot.scheme,
        slotIndex,
        signature: pq.signature,
        nonce,
        issuedAt,
        expiresAt,
        newAuthority: newAuthority.publicKey,
      });
      const fp = footprint(ixBytes.length);

      const record: RecoveryRecord = {
        id: nextId('rec'),
        at: Date.now(),
        from: current.authority,
        to: newAuthority.address,
        scheme: slot.scheme,
        mode: report.mode,
        ok: report.ok,
        reason,
        transactionBytes: fp.transaction,
        checks: report.checks,
        newPhrase: report.ok ? newPhrase : undefined,
      };

      if (!report.ok) {
        setVault((prev) => ({
          ...prev,
          recoveries: [record, ...prev.recoveries].slice(0, 40),
          events: [
            makeEvent(
              'reject',
              'Recovery refused by the network',
              `${report.failed.join(' · ')}`,
              false,
            ),
            ...prev.events,
          ].slice(0, 120),
        }));
        return { report, record, committed: false };
      }

      setVault((prev) => ({
        ...prev,
        authority: newAuthority.address,
        authoritySecretB64: toBase64(newAuthority.secretSeed),
        mnemonic: newPhrase,
        retiredAuthorities: [
          ...prev.retiredAuthorities,
          prev.authority,
        ],
        slots: prev.slots.map((s) =>
          s.id === slotId ? { ...s, status: 'used', lastUsedAt: issuedAt } : s,
        ),
        usedNonces: [...prev.usedNonces, nonce],
        recoveries: [record, ...prev.recoveries].slice(0, 40),
        events: [
          makeEvent(
            'recover',
            `Authority recovered via ${SCHEMES[slot.scheme].shortName}`,
            `${report.mode} mode. Authority ${prev.authority.slice(0, 6)}… rotated to ${newAuthority.address.slice(0, 6)}… Slot consumed.`,
            true,
          ),
          ...prev.events,
        ].slice(0, 120),
      }));

      return {
        report,
        record,
        newPhrase,
        newAuthority: newAuthority.address,
        committed: true,
      };
    },
    [],
  );

  const setHealth = useCallback(
    (scheme: SignSchemeId, health: SchemeHealth) => {
      const label =
        scheme === 'ed25519' ? 'Ed25519' : SCHEMES[scheme as PqSchemeId].name;
      setVault((prev) => ({
        ...prev,
        network: {
          ...prev.network,
          health: { ...prev.network.health, [scheme]: health },
        },
        events: [
          makeEvent(
            'network',
            `Network signature policy: ${label} → ${health}`,
            health === 'broken'
              ? 'The network stops accepting this scheme. Anything that depends on it is now inert.'
              : health === 'deprecated'
                ? 'Still accepted, but scheduled for withdrawal.'
                : 'Accepted.',
            health !== 'broken',
          ),
          ...prev.events,
        ].slice(0, 120),
      }));
    },
    [],
  );

  const classicalTransferAttempt = useCallback(() => {
    const current = vaultRef.current;
    const message = `solana/v1/transfer\nfrom=${current.authority}\nto=9xQeWvG816bUx9EPfEZg6cN2n4t5o7qU3sQ2bTg9YQ3s\nlamports=1250000000`;
    const signature = ed25519Sign(fromBase64(current.authoritySecretB64), message);
    const healthy = current.network.health.ed25519 !== 'broken';
    return {
      ok: healthy,
      message,
      detail: healthy
        ? `Ed25519 signature (${signature.length} B) accepted — 1.25 SOL moved. Nothing stops this today, which is exactly the problem.`
        : 'Transaction rejected: the network no longer accepts Ed25519. The signature is still mathematically valid — it just has no standing. This is the moment recovery keys exist for.',
    };
  }, []);

  const clearEvents = useCallback(() => {
    setVault((prev) => ({ ...prev, events: [] }));
  }, []);

  const value = useMemo<LifelineContextValue>(
    () => ({
      vault,
      reset,
      register,
      recheck,
      recover,
      setHealth,
      classicalTransferAttempt,
      clearEvents,
    }),
    [vault, reset, register, recheck, recover, setHealth, classicalTransferAttempt, clearEvents],
  );

  return <LifelineContext.Provider value={value}>{children}</LifelineContext.Provider>;
}

export function useLifeline(): LifelineContextValue {
  const ctx = useContext(LifelineContext);
  if (!ctx) throw new Error('useLifeline must be used inside <LifelineProvider>');
  return ctx;
}

function describeFootprint(fp: Footprint): string {
  if (fp.verdict === 'legacy') return `${fp.headroom} B under the 1,232 B legacy limit`;
  if (fp.verdict === 'v1-only')
    return `${fp.overflow === 0 ? `${fp.headroom} B` : '0 B'} left under the 4,096 B v1 limit — needs transaction v1`;
  return `${fp.overflow} B over the v1 ceiling — must be chunked across ${fp.chunks} transactions`;
}
