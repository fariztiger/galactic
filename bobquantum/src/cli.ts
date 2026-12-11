#!/usr/bin/env node
/**
 * `bobquantum` — everything the package can do, from a terminal.
 *
 * The drill command is the one to run first: it registers a recovery key on a
 * simulated account and then recovers it, printing every rule that was checked
 * and the exact transaction size at each step. That is the whole thesis of the
 * package in one command.
 */

import { ed25519 } from '@noble/curves/ed25519.js';
import { base58Encode, randomBytes } from './core/bytes.js';
import { recoverAuthorityMessage, registerSlotMessage } from './messages.js';
import { createProvider, DEFAULT_DOMAIN, SCHEME_IDS, getScheme, isSchemeId, listSchemes } from './schemes/index.js';
import type { SchemeId } from './schemes/types.js';
import { describeFootprint, footprintFor, registerInstructionSize, transactionSize } from './solana/size.js';
import { decodeRegisterInstruction, PROGRAM_ID } from './solana/wire.js';
import { DEFAULT_NETWORK, type NetworkPolicy, type VerificationReport } from './verifier/index.js';
import { explain, scanFleet, stressTest, type WalletDescriptor } from './readiness.js';
import { RecoverySimulator } from './simulator.js';

/**
 * `bobquantum size | head` is a normal way to use a CLI. Node raises EPIPE when
 * the reader closes early, and an unhandled error event prints a stack trace and
 * exits 1 — which looks like a broken tool to anyone piping output.
 */
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

const out = (line = ''): void => {
  process.stdout.write(`${line}\n`);
};

const rule = (label: string): void => {
  out('');
  out(`── ${label} ${'─'.repeat(Math.max(0, 66 - label.length))}`);
};

function table(rows: string[][], headers: string[]): void {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => (row[index] ?? '').length)),
  );
  const line = (cells: string[]): string =>
    cells.map((cell, index) => (cell ?? '').padEnd(widths[index] ?? 0)).join('  ').trimEnd();
  out(line(headers));
  out(widths.map((width) => '─'.repeat(width)).join('  '));
  for (const row of rows) out(line(row));
}

function printReport(report: VerificationReport): void {
  for (const check of report.checks) {
    const mark = check.bypassed ? 'skip' : check.ok ? ' ok ' : 'FAIL';
    out(`  [${mark}] ${check.label}`);
    if (!check.ok || check.bypassed) out(`         ${check.detail}`);
  }
  out(
    `  mode: ${report.mode} · ${report.ok ? 'all required rules passed' : `${report.failed.length} failed`}`,
  );
}

function parseScheme(value: string | undefined): SchemeId {
  if (value && isSchemeId(value)) return value;
  if (value) throw new Error(`unknown scheme: ${value}`);
  return 'falcon-512';
}

function parseNetwork(argv: string[]): NetworkPolicy {
  if (argv.includes('--ed25519-broken')) {
    return { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, ed25519: 'broken' } };
  }
  if (argv.includes('--ed25519-deprecated')) {
    return { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, ed25519: 'deprecated' } };
  }
  return DEFAULT_NETWORK;
}

function demoWallets(count = 6): WalletDescriptor[] {
  const patterns: Array<Array<{ scheme: SchemeId; status: 'active' | 'used' | 'retired' }>> = [
    [],
    [{ scheme: 'ml-dsa-44', status: 'active' }],
    [{ scheme: 'falcon-512', status: 'active' }],
    [
      { scheme: 'ml-dsa-44', status: 'active' },
      { scheme: 'falcon-512', status: 'active' },
    ],
    [
      { scheme: 'falcon-512', status: 'used' },
      { scheme: 'slh-dsa-sha2-128s', status: 'active' },
    ],
    [
      { scheme: 'ml-dsa-65', status: 'active' },
      { scheme: 'slh-dsa-sha2-128s', status: 'active' },
      { scheme: 'falcon-512', status: 'retired' },
    ],
  ];
  const names = ['Treasury', 'Deployer', 'Fee payer', 'Multisig signer', 'Cold vault', 'Ops hot wallet'];
  return Array.from({ length: count }, (_, index) => ({
    address: base58Encode(randomBytes(32)),
    name: names[index % names.length],
    slots: patterns[index % patterns.length] ?? [],
  }));
}

function cmdSchemes(): void {
  rule('Scheme catalogue');
  table(
    listSchemes().map((spec) => [
      spec.id,
      spec.standard,
      `${spec.publicKeyLen}`,
      `${spec.signatureLen}`,
      spec.family,
      spec.domainSeparation,
    ]),
    ['scheme', 'standard', 'pk B', 'sig B', 'family', 'domain separation'],
  );
  out('');
  out(`Domain tag: ${DEFAULT_DOMAIN}`);
  out('Falcon has no context parameter in FN-DSA, so BobQuantum frames the message as');
  out('u32le(len) ‖ domain ‖ message. That is a BobQuantum convention, not the standard.');
}

function cmdSize(argv: string[]): void {
  const target = argv[0];
  const ids = target ? [parseScheme(target)] : SCHEME_IDS;
  rule('Transaction footprint');
  table(
    ids.flatMap((id) =>
      (['register', 'recover'] as const).map((kind) => {
        const footprint = footprintFor(id, kind);
        return [
          id,
          kind,
          `${footprint.instructionData}`,
          `${footprint.transaction}`,
          footprint.verdict,
          `${footprint.headroom}`,
        ];
      }),
    ),
    ['scheme', 'ix', 'data B', 'tx B', 'verdict', 'headroom'],
  );
  out('');
  for (const id of ids) {
    out(`${id}: register ${describeFootprint(footprintFor(id, 'register'))}`);
    out(`${' '.repeat(id.length)}  recover  ${describeFootprint(footprintFor(id, 'recover'))}`);
  }
  out('');
  out('Legacy ceiling 1,232 B · transaction v1 ceiling 4,096 B. The PQ signature rides in');
  out('instruction data, so the only transaction signature is the fee payer’s Ed25519 —');
  out('which is why any sponsor can submit a recovery.');
}

function cmdKeygen(argv: string[]): void {
  const scheme = parseScheme(argv[0]);
  const provider = createProvider(scheme);
  const keys = provider.keygen();
  rule(`Keygen · ${scheme}`);
  out(`public key   ${keys.publicKey.length} B`);
  out(`secret key   ${keys.secretKey.length} B (not printed)`);
  out(`domain       ${provider.domain}`);
  out(`register ix  ${registerInstructionSize(scheme)} B → tx ${transactionSize(registerInstructionSize(scheme))} B`);
}

function cmdDrill(argv: string[]): void {
  const scheme = parseScheme(argv[0]);
  const network = parseNetwork(argv);
  const protocolTag = argv.includes('--lifeline') ? 'lifeline/v1' : 'bobquantum/v1';
  const simulator = new RecoverySimulator({ network, protocolTag });
  const authorityKeys = ed25519.utils.randomSecretKey();
  const authority = base58Encode(ed25519.getPublicKey(authorityKeys));
  const pq = simulator.keypair(scheme);

  rule(`Drill · register ${scheme} on ${network.cluster}`);
  out(`authority    ${authority}`);
  out(`pq scheme    ${scheme} (${getScheme(scheme).standard})`);
  out(`program id   ${PROGRAM_ID}`);
  out(`protocol tag ${protocolTag}`);

  const nonce = simulator.nonce();
  const issuedAt = simulator.now();
  const expiresAt = issuedAt + 900;
  const message = registerSlotMessage({
    protocolTag,
    cluster: network.cluster,
    authority,
    scheme,
    publicKey: pq.publicKey,
    nonce,
    issuedAt,
    expiresAt,
  });
  const registered = simulator.register({
    authority,
    scheme,
    publicKey: pq.publicKey,
    authoritySignature: ed25519.sign(new TextEncoder().encode(message), authorityKeys),
    proofOfPossession: pq.sign(message),
    nonce,
    issuedAt,
    expiresAt,
  });
  printReport(registered.report);
  out(`  account    ${registered.account.slots.length} slot · ${registered.data.length} B ix data`);
  out(
    `  tx size    ${transactionSize(registered.data.length)} B — ${describeFootprint(footprintFor(scheme, 'register'))}`,
  );
  const decoded = decodeRegisterInstruction(registered.data);
  out(`  decoded    ${decoded.scheme} · pk ${decoded.publicKey.length} B · sig ${decoded.signature.length} B`);

  rule(`Drill · recover with ${scheme}`);
  const newAuthority = base58Encode(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));
  const rNonce = simulator.nonce();
  const rIssued = simulator.now();
  const reason = 'Rotating after a scheme advisory';
  const recoverMessage = recoverAuthorityMessage({
    protocolTag,
    cluster: network.cluster,
    authority,
    newAuthority,
    scheme,
    slotIndex: 0,
    nonce: rNonce,
    issuedAt: rIssued,
    expiresAt: rIssued + 900,
    reason,
  });
  const guardian =
    network.health.ed25519 === 'broken'
      ? undefined
      : ed25519.sign(new TextEncoder().encode(recoverMessage), authorityKeys);

  const recovered = simulator.recover({
    authority,
    newAuthority,
    slotIndex: 0,
    pqSignature: pq.sign(recoverMessage),
    authoritySignature: guardian,
    nonce: rNonce,
    issuedAt: rIssued,
    expiresAt: rIssued + 900,
    reason,
  });
  printReport(recovered.report);
  out(`  new auth   ${newAuthority}`);
  out(
    `  tx size    ${transactionSize(recovered.data.length)} B — ${describeFootprint(footprintFor(scheme, 'recover'))}`,
  );
  out(`  slot       ${recovered.account.slots[0]?.status} · rotated=${recovered.account.rotated}`);

  rule('Replay the same recovery');
  out(`  ${expectFailure(() => simulator.recover({
    authority,
    newAuthority,
    slotIndex: 0,
    pqSignature: pq.sign(recoverMessage),
    authoritySignature: guardian,
    nonce: rNonce,
    issuedAt: rIssued,
    expiresAt: rIssued + 900,
    reason,
  }))}`);
  out('  the account moved, the slot is spent and the nonce is used: the same bytes buy nothing');

  rule('What the rules catch');
  const victim = new RecoverySimulator({ network, protocolTag });
  const victimKeys = ed25519.utils.randomSecretKey();
  const victimAuthority = base58Encode(ed25519.getPublicKey(victimKeys));
  const victimPq = victim.keypair(scheme);
  const vNonce = victim.nonce();
  const vNow = victim.now();
  const vMsg = registerSlotMessage({
    protocolTag,
    cluster: network.cluster,
    authority: victimAuthority,
    scheme,
    publicKey: victimPq.publicKey,
    nonce: vNonce,
    issuedAt: vNow,
    expiresAt: vNow + 900,
  });
  victim.register({
    authority: victimAuthority,
    scheme,
    publicKey: victimPq.publicKey,
    authoritySignature: ed25519.sign(new TextEncoder().encode(vMsg), victimKeys),
    proofOfPossession: victimPq.sign(vMsg),
    nonce: vNonce,
    issuedAt: vNow,
    expiresAt: vNow + 900,
  });

  const honestDest = base58Encode(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));
  const attackerDest = base58Encode(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));
  const tNonce = victim.nonce();
  const tNow = victim.now();
  const signedFor = recoverAuthorityMessage({
    protocolTag,
    cluster: network.cluster,
    authority: victimAuthority,
    newAuthority: honestDest,
    scheme,
    slotIndex: 0,
    nonce: tNonce,
    issuedAt: tNow,
    expiresAt: tNow + 900,
    reason,
  });
  out('');
  out('redirect: a signature over one destination re-pointed at another');
  out(`  ${expectFailure(() => victim.recover({
    authority: victimAuthority,
    newAuthority: attackerDest,
    slotIndex: 0,
    pqSignature: victimPq.sign(signedFor),
    authoritySignature: ed25519.sign(new TextEncoder().encode(signedFor), victimKeys),
    nonce: tNonce,
    issuedAt: tNow,
    expiresAt: tNow + 900,
    reason,
  }))}`);

  out('  the program rebuilds the message from the instruction fields, so the redirect');
  out('  breaks the binding — and the signature with it, since it was over different bytes.');

  const staleNow = victim.now() - 5_000;
  const staleNonce = victim.nonce();
  const staleMsg = recoverAuthorityMessage({
    protocolTag,
    cluster: network.cluster,
    authority: victimAuthority,
    newAuthority: honestDest,
    scheme,
    slotIndex: 0,
    nonce: staleNonce,
    issuedAt: staleNow,
    expiresAt: staleNow + 900,
    reason,
  });
  out('');
  out('staleness: a recovery signed five thousand seconds ago');
  out(`  ${expectFailure(() => victim.recover({
    authority: victimAuthority,
    newAuthority: honestDest,
    slotIndex: 0,
    pqSignature: victimPq.sign(staleMsg),
    authoritySignature: ed25519.sign(new TextEncoder().encode(staleMsg), victimKeys),
    nonce: staleNonce,
    issuedAt: staleNow,
    expiresAt: staleNow + 900,
    reason,
  }))}`);
}

function expectFailure(run: () => unknown): string {
  try {
    run();
    process.exitCode = 1;
    return 'ACCEPTED — BUG: this attack should have been rejected';
  } catch (error) {
    const failed = (error as { failed?: string[] }).failed;
    if (failed && failed.length > 0) return `rejected by ${failed.join(' + ')}`;
    return `rejected: ${(error as Error).message}`;
  }
}

function cmdScan(argv: string[]): void {
  const network = parseNetwork(argv);
  const report = scanFleet(demoWallets(), network);
  rule(`Readiness · ${report.cluster}`);
  table(
    [...report.wallets]
      .sort((a, b) => riskRank(a.risk) - riskRank(b.risk))
      .map((wallet) => [
        wallet.name,
        `${wallet.coverage.score}/3`,
        wallet.risk,
        wallet.coverage.headline,
        wallet.coverage.liveAssumptions.join('+') || '—',
      ]),
    ['account', 'score', 'risk', 'coverage', 'assumptions'],
  );
  out('');
  out(explain(report));
  if (report.topActions.length > 0) {
    out('');
    out('Most urgent:');
    for (const action of report.topActions) {
      out(`  P${action.priority}  ${action.title}`);
      out(`        ${action.detail}`);
    }
  }
}

function cmdStress(argv: string[]): void {
  const network = parseNetwork(argv);
  const results = stressTest(demoWallets(), network);
  rule('Stress test · one scheme withdrawn at a time');
  table(
    results.map((result) => [
      result.scheme,
      `${result.survivable.length}`,
      `${result.stranded.length}`,
      result.stranded.length === 0 ? 'none' : `${result.stranded.slice(0, 4).join(', ')}…`,
    ]),
    ['withdrawn scheme', 'survive', 'stranded', 'first stranded accounts'],
  );
  out('');
  out('A wallet holding only lattice slots disappears when the whole lattice family does.');
  out('That is what the hash-based backup is for.');
}

function cmdHelp(): void {
  out('bobquantum — post-quantum recovery keys for Solana');
  out('');
  out('  bobquantum schemes                 list the seven parameter sets');
  out('  bobquantum size [scheme]           transaction footprint per scheme');
  out('  bobquantum keygen <scheme>         generate a key pair');
  out('  bobquantum drill [scheme]          register + recover on the simulator');
  out('  bobquantum scan                    scan a demo fleet');
  out('  bobquantum stress                  withdraw each scheme in turn');
  out('');
  out('  --ed25519-broken / --ed25519-deprecated   change the network policy');
  out('  --lifeline                                use the Lifeline protocol tag');
  out('');
  out(`schemes: ${SCHEME_IDS.join(', ')}`);
}

function riskRank(risk: string): number {
  return { critical: 0, high: 1, moderate: 2, low: 3 }[risk as 'critical'] ?? 4;
}

function main(argv: string[]): void {
  const [command, ...rest] = argv;
  switch (command) {
    case undefined:
    case '--help':
    case '-h':
    case 'help':
      return cmdHelp();
    case 'schemes':
      return cmdSchemes();
    case 'size':
      return cmdSize(rest);
    case 'keygen':
      return cmdKeygen(rest);
    case 'drill':
      return cmdDrill(rest);
    case 'scan':
      return cmdScan(rest);
    case 'stress':
      return cmdStress(rest);
    default:
      out(`unknown command: ${command}`);
      cmdHelp();
      process.exitCode = 1;
  }
}

main(process.argv.slice(2));
