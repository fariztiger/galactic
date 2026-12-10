import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_NETWORK,
  explain,
  recommendScheme,
  scanFleet,
  scanWallet,
  sizeVerdict,
  stressTest,
  withdraw,
} from '../dist/index.js';

const wallet = (name, slots) => ({ name, address: `${name}-address`, slots });

const fleet = [
  wallet('treasury', []),
  wallet('deployer', [{ scheme: 'ml-dsa-44', status: 'active' }]),
  wallet('vault', [
    { scheme: 'ml-dsa-44', status: 'active' },
    { scheme: 'slh-dsa-sha2-128s', status: 'active' },
  ]),
  wallet('ops', [
    { scheme: 'falcon-512', status: 'used' },
    { scheme: 'slh-dsa-sha2-128s', status: 'active' },
    { scheme: 'ml-dsa-65', status: 'active' },
  ]),
];

describe('single account scan', () => {
  it('calls an empty account critical and lists the first step', () => {
    const finding = scanWallet(fleet[0]);
    assert.equal(finding.risk, 'critical');
    assert.equal(finding.survivesEd25519Withdrawal, false);
    assert.equal(finding.actions[0].instruction, 'register');
    assert.ok(finding.actions[0].footprint);
  });

  it('calls a single lattice slot high risk and asks for a hash backup', () => {
    const finding = scanWallet(fleet[1]);
    assert.equal(finding.risk, 'high');
    assert.ok(finding.actions.some((action) => action.id === 'add-hash-backup'));
  });

  it('rates a lattice plus hash pair moderate', () => {
    const finding = scanWallet(fleet[2]);
    assert.equal(finding.risk, 'moderate');
    assert.equal(finding.coverage.score, 2);
  });

  it('escalates every account when Ed25519 is deprecated or broken', () => {
    const deprecated = { ...DEFAULT_NETWORK, health: { ...DEFAULT_NETWORK.health, ed25519: 'deprecated' } };
    const finding = scanWallet(fleet[2], deprecated);
    assert.equal(finding.risk, 'high');
    assert.ok(finding.actions.some((action) => action.id === 'schedule-rotation'));

    const broken = withdraw(DEFAULT_NETWORK, 'ed25519');
    const urgent = scanWallet(fleet[2], broken);
    assert.ok(urgent.actions.some((action) => action.id === 'recover-now'));
  });

  it('keeps rotation plans ordered by priority', () => {
    const finding = scanWallet(fleet[3]);
    const priorities = finding.actions.map((action) => action.priority);
    assert.deepEqual(priorities, [...priorities].sort((a, b) => a - b));
  });
});

describe('fleet scan', () => {
  it('summarises risk, survivability and deduplicated actions', () => {
    const report = scanFleet(fleet, DEFAULT_NETWORK, 1_800_000_000);
    assert.equal(report.total, 4);
    assert.equal(report.byRisk.critical, 1);
    assert.equal(report.survivable, 75);
    const titles = report.topActions.map((action) => action.title);
    assert.equal(new Set(titles).size, titles.length);

    // Two unprotected accounts produce one step with a count, not two entries.
    const duplicated = scanFleet([wallet('a', []), wallet('b', [])]);
    const registerSteps = duplicated.topActions.filter((action) => action.id === 'register-first');
    assert.equal(registerSteps.length, 1);
    assert.match(registerSteps[0].title, /2 accounts/);
  });

  it('explains itself in one paragraph', () => {
    const report = scanFleet(fleet);
    const text = explain(report);
    assert.match(text, /survive an Ed25519 withdrawal/);
    assert.match(text, /Most urgent/);
    assert.ok(text.length > 80);
  });

  it('handles an empty fleet without dividing by zero', () => {
    const report = scanFleet([]);
    assert.equal(report.total, 0);
    assert.equal(report.survivable, 0);
    assert.equal(report.headline, 'Nothing scanned');
  });
});

describe('stress test', () => {
  it('withdraws one scheme at a time and names the stranded accounts', () => {
    const results = stressTest(fleet, DEFAULT_NETWORK, ['ml-dsa-44', 'slh-dsa-sha2-128s', 'ed25519']);
    const mldsa = results.find((result) => result.scheme === 'ml-dsa-44');
    assert.deepEqual(mldsa.stranded, ['treasury', 'deployer']);
    assert.ok(mldsa.survivable.includes('vault'));

    const slh = results.find((result) => result.scheme === 'slh-dsa-sha2-128s');
    // Only the account that never registered anything is stranded.
    assert.deepEqual(slh.stranded, ['treasury']);

    const classical = results.find((result) => result.scheme === 'ed25519');
    assert.equal(classical.stranded.length, 1);
    assert.deepEqual(classical.stranded, ['treasury']);
    assert.ok(classical.pqOnly.includes('deployer'));
  });
});

describe('recommendations', () => {
  it('prefers Falcon for legacy-transaction fit', () => {
    assert.equal(recommendScheme(DEFAULT_NETWORK, 'legacy'), 'falcon-512');
  });

  it('prefers SLH-DSA for hash diversity and ML-DSA for standards', () => {
    assert.equal(recommendScheme(DEFAULT_NETWORK, 'hash'), 'slh-dsa-sha2-128s');
    assert.equal(recommendScheme(DEFAULT_NETWORK, 'standard'), 'ml-dsa-44');
  });

  it('never recommends a withdrawn scheme', () => {
    const network = withdraw(DEFAULT_NETWORK, 'falcon-512');
    assert.notEqual(recommendScheme(network, 'legacy'), 'falcon-512');
    assert.equal(recommendScheme(network, 'legacy'), 'ml-dsa-44');
  });

  it('raises when every scheme is gone', () => {
    let network = DEFAULT_NETWORK;
    for (const id of Object.keys(network.health)) network = withdraw(network, id);
    assert.throws(() => recommendScheme(network, 'legacy'), /every scheme is withdrawn/);
  });

  it('describes a scheme footprint in one line', () => {
    const line = sizeVerdict('falcon-512');
    assert.match(line, /falcon-512/);
    assert.match(line, /legacy/);
  });
});
