/**
 * Readiness scanning.
 *
 * A scanner is only worth running if it can answer three questions about a real
 * account:
 *
 *   1. If Ed25519 were withdrawn tomorrow, could this account still prove
 *      ownership?   (`coverageFor`)
 *   2. If one PQ scheme broke, which accounts would still survive?
 *      (`stressTest`)
 *   3. What do I do first, and will the transaction fit?   (`rotationPlan`)
 *
 * Everything here is pure: you feed it account state (decoded from the chain,
 * or from a mock) and it returns findings. No RPC, no network, so it runs in a
 * CI job, a dashboard build, or a browser tab.
 */

import { getScheme, SCHEME_IDS } from './schemes/specs.js';
import type { SchemeId } from './schemes/types.js';
import { describeFootprint, footprintFor } from './solana/size.js';
import type { Footprint } from './solana/size.js';
import { MAX_SLOTS, coverageFor, type Coverage, type CoverageSlot, type NetworkPolicy, type SchemeHealth, DEFAULT_NETWORK } from './verifier/index.js';

export interface WalletDescriptor {
  /** Human label; falls back to the address. */
  name?: string;
  address: string;
  /** Recovery slots as stored on chain, decoded with `decodeAccount`. */
  slots: CoverageSlot[];
  /** Optional: who can upgrade / spend, for context in reports. */
  owner?: string;
}

export type Risk = 'critical' | 'high' | 'moderate' | 'low';

export interface ReadinessAction {
  id: string;
  priority: 1 | 2 | 3;
  title: string;
  detail: string;
  /** Instruction a wallet would send to resolve it. */
  instruction: 'register' | 'recover' | 'retire';
  scheme?: SchemeId;
  footprint?: Footprint;
}

export interface WalletFinding {
  address: string;
  name: string;
  coverage: Coverage;
  risk: Risk;
  /** True when the account survives loss of Ed25519 today. */
  survivesEd25519Withdrawal: boolean;
  actions: ReadinessAction[];
}

export function scanWallet(wallet: WalletDescriptor, network: NetworkPolicy = DEFAULT_NETWORK): WalletFinding {
  const coverage = coverageFor(wallet.slots, network);
  const survives = coverage.activeSlots > 0;
  const risk: Risk = !survives
    ? 'critical'
    : coverage.score === 1 || network.health.ed25519 !== 'healthy'
      ? 'high'
      : coverage.score === 2
        ? 'moderate'
        : 'low';
  return {
    address: wallet.address,
    name: wallet.name ?? wallet.address,
    coverage,
    risk,
    survivesEd25519Withdrawal: survives,
    actions: rotationPlan(wallet, network, coverage),
  };
}

/**
 * Ordered remediation steps for one account, with the transaction footprint of
 * each so the caller knows whether it needs transaction v1.
 */
export function rotationPlan(
  wallet: WalletDescriptor,
  network: NetworkPolicy = DEFAULT_NETWORK,
  coverage: Coverage = coverageFor(wallet.slots, network),
): ReadinessAction[] {
  const actions: ReadinessAction[] = [];
  const live = wallet.slots.filter((s) => s.status === 'active');
  const free = wallet.slots.length < MAX_SLOTS;

  if (live.length === 0 && free) {
    const scheme = recommendScheme(network, 'legacy');
    actions.push({
      id: 'register-first',
      priority: 1,
      title: `Register a ${scheme} recovery key`,
      detail:
        'Nothing protects this account today. One signature now is the difference between a migration and a loss.',
      instruction: 'register',
      scheme,
      footprint: footprintFor(scheme, 'register'),
    });
  }

  if (live.length > 0 && !live.some((s) => getScheme(s.scheme).family === 'hash-based') && free) {
    const scheme = recommendScheme(network, 'hash');
    actions.push({
      id: 'add-hash-backup',
      priority: 1,
      title: `Add a ${scheme} (hash-based) slot`,
      detail:
        'Your live slots are all lattice-based. Falcon and ML-DSA fall to the same advance; SLH-DSA rests on hash functions, so it fails only if the other family does not.',
      instruction: 'register',
      scheme,
      footprint: footprintFor(scheme, 'register'),
    });
  }

  if (live.length === 1 && live.some((s) => getScheme(s.scheme).family === 'lattice') && free) {
    const scheme = recommendScheme(network, 'lattice');
    actions.push({
      id: 'add-second-lattice',
      priority: 2,
      title: `Add a second lattice slot (${scheme})`,
      detail:
        'A second parameter set does not add an assumption, but it removes a single point of failure inside the family — cheap insurance against a scheme-specific flaw.',
      instruction: 'register',
      scheme,
      footprint: footprintFor(scheme, 'register'),
    });
  }

  if (live.length > 0 && !free) {
    actions.push({
      id: 'retire-before-register',
      priority: 2,
      title: 'Retire a spent slot to free capacity',
      detail: `${wallet.slots.length}/${MAX_SLOTS} slots are occupied. Used and retired slots can be reclaimed before adding another key.`,
      instruction: 'retire',
    });
  }

  if (network.health.ed25519 === 'broken') {
    actions.push({
      id: 'recover-now',
      priority: 1,
      title: 'Recover the authority to a fresh key',
      detail:
        'Ed25519 is withdrawn. Recovery is PQ-only from here on; do it while your slot is still active, then re-register under the new authority.',
      instruction: 'recover',
    });
  } else if (network.health.ed25519 === 'deprecated') {
    actions.push({
      id: 'schedule-rotation',
      priority: 2,
      title: 'Schedule the rotation',
      detail: 'Ed25519 is deprecated; the withdrawal date is the deadline for every account you are responsible for.',
      instruction: 'recover',
    });
  }

  return actions.sort((a, b) => a.priority - b.priority);
}

export interface FleetReport {
  scannedAt: number;
  cluster: string;
  wallets: WalletFinding[];
  total: number;
  byRisk: Record<Risk, number>;
  /** Share of accounts that would survive an Ed25519 withdrawal today. */
  survivable: number;
  headline: string;
  topActions: ReadinessAction[];
}

export function scanFleet(
  wallets: WalletDescriptor[],
  network: NetworkPolicy = DEFAULT_NETWORK,
  now: number = Math.floor(Date.now() / 1000),
): FleetReport {
  const findings = wallets.map((wallet) => scanWallet(wallet, network));
  const byRisk: Record<Risk, number> = { critical: 0, high: 0, moderate: 0, low: 0 };
  for (const finding of findings) byRisk[finding.risk] += 1;
  const safe = findings.filter((finding) => finding.survivesEd25519Withdrawal).length;
  const survivable = findings.length === 0 ? 0 : Math.round((safe / findings.length) * 100);

  // The same remediation applies to many accounts; report it once, with a count,
  // so a fleet of fifty unprotected wallets yields five steps, not fifty.
  const groups = new Map<string, { action: ReadinessAction; count: number }>();
  for (const finding of findings) {
    for (const action of finding.actions) {
      const key = `${action.id}:${action.scheme ?? ''}`;
      const existing = groups.get(key);
      if (existing) existing.count += 1;
      else groups.set(key, { action, count: 1 });
    }
  }
  const topActions = [...groups.values()]
    .sort((a, b) => a.action.priority - b.action.priority)
    .slice(0, 5)
    .map(({ action, count }) =>
      count > 1 ? { ...action, title: `${action.title} — ${count} accounts` } : action,
    );

  return {
    scannedAt: now,
    cluster: network.cluster,
    wallets: findings,
    total: findings.length,
    byRisk,
    survivable,
    headline:
      findings.length === 0
        ? 'Nothing scanned'
        : `${safe}/${findings.length} accounts survive an Ed25519 withdrawal (${survivable}%), ${byRisk.critical} unprotected`,
    topActions,
  };
}

/** Pick a scheme for a goal, skipping anything the network has withdrawn. */
export function recommendScheme(
  network: NetworkPolicy = DEFAULT_NETWORK,
  goal: 'legacy' | 'hash' | 'lattice' | 'standard' = 'legacy',
): SchemeId {
  const healthy = (id: SchemeId) => network.health[id] !== 'broken';
  const preference: SchemeId[] =
    goal === 'hash'
      ? ['slh-dsa-sha2-128s', 'slh-dsa-sha2-128f']
      : goal === 'standard'
        ? ['ml-dsa-44', 'ml-dsa-65', 'ml-dsa-87']
        : goal === 'lattice'
          ? ['ml-dsa-44', 'falcon-512', 'ml-dsa-65']
          : ['falcon-512', 'ml-dsa-44', 'slh-dsa-sha2-128s'];
  const chosen = preference.find(healthy);
  if (!chosen) throw new Error('every scheme is withdrawn on this network');
  return chosen;
}

/** A copy of the policy with one scheme withdrawn — for dry runs and demos. */
export function withdraw(network: NetworkPolicy, scheme: SchemeId | 'ed25519'): NetworkPolicy {
  return {
    ...network,
    health: { ...network.health, [scheme]: 'broken' as SchemeHealth } as NetworkPolicy['health'],
  };
}

export interface StressResult {
  /** The withdrawn scheme, or `ed25519` for a full classical withdrawal. */
  scheme: SchemeId | 'ed25519';
  /** Accounts that would still hold a live, accepted recovery slot. */
  survivable: string[];
  stranded: string[];
  /** Accounts whose recovery would fall back to PQ-only (guarded rule skipped). */
  pqOnly: string[];
}

/**
 * "What breaks if this scheme falls?" — every scheme (and Ed25519 itself)
 * withdrawn in turn, with the accounts that stop being recoverable.
 *
 * This is the report to hand to whoever signs off on a treasury wallet.
 */
export function stressTest(
  wallets: WalletDescriptor[],
  network: NetworkPolicy = DEFAULT_NETWORK,
  scenarios: Array<SchemeId | 'ed25519'> = [...SCHEME_IDS, 'ed25519'],
): StressResult[] {
  return scenarios.map((scheme) => {
    const after = withdraw(network, scheme);
    const survivable: string[] = [];
    const stranded: string[] = [];
    const pqOnly: string[] = [];
    for (const wallet of wallets) {
      const label = wallet.name ?? wallet.address;
      const live = wallet.slots.filter(
        (slot) => slot.status === 'active' && after.health[slot.scheme] !== 'broken',
      );
      if (live.length > 0) survivable.push(label);
      else stranded.push(label);
      if (after.health.ed25519 === 'broken' && live.length > 0) pqOnly.push(label);
    }
    return { scheme, survivable, stranded, pqOnly };
  });
}

/** One-paragraph summary suitable for a PR comment or a dashboard panel. */
export function explain(report: FleetReport | WalletFinding): string {
  if ('wallets' in report) {
    const worst = report.wallets.filter((w) => w.risk === 'critical' || w.risk === 'high');
    if (worst.length === 0) {
      return `${report.headline}. Every account holds at least one hash-based or multi-family recovery slot, and each one was checked against the current accepted-signature list.`;
    }
    return `${report.headline}. Highest-risk: ${worst
      .slice(0, 3)
      .map((w) => w.name)
      .join(', ')}. Most urgent step: ${report.topActions[0]?.title ?? 'none'}.`;
  }
  const action = report.actions[0];
  return `${report.name} is ${report.coverage.headline.toLowerCase()} (score ${report.coverage.score}/3, risk ${report.risk}). ${
    report.coverage.advice[0] ?? 'Coverage is adequate.'
  }${action ? ` Next: ${action.title}.` : ''}`;
}

/** Convenience for CLI output: a scheme's size verdict in one line. */
export function sizeVerdict(scheme: SchemeId): string {
  const spec = getScheme(scheme);
  return `${scheme} (${spec.standard}): register ${describeFootprint(footprintFor(scheme, 'register'))}; recover ${describeFootprint(
    footprintFor(scheme, 'recover'),
  )}`;
}
