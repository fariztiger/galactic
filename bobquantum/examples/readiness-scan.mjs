/**
 * Fleet readiness, in about forty lines.
 *
 * Run: node examples/readiness-scan.mjs
 *
 * Feed it account state decoded from chain — or from a mock, as here — and get
 * back risk, coverage, the steps that fix it, and what happens if each scheme
 * falls in turn.
 */

import { DEFAULT_NETWORK, explain, scanFleet, stressTest, withdraw } from '../dist/index.js';

const fleet = [
  { name: 'Treasury', address: 'Tr34sury1111111111111111111111111111111111', slots: [] },
  {
    name: 'Deployer',
    address: 'D3ployer11111111111111111111111111111111111',
    slots: [{ scheme: 'ml-dsa-44', status: 'active' }],
  },
  {
    name: 'Vault',
    address: 'V4ult1111111111111111111111111111111111111',
    slots: [
      { scheme: 'ml-dsa-44', status: 'active' },
      { scheme: 'slh-dsa-sha2-128s', status: 'active' },
    ],
  },
  {
    name: 'Ops',
    address: '0ps111111111111111111111111111111111111111',
    slots: [
      { scheme: 'falcon-512', status: 'used' },
      { scheme: 'slh-dsa-sha2-128s', status: 'active' },
    ],
  },
];

const report = scanFleet(fleet);
console.log(explain(report));

console.log('\nMost urgent steps:');
for (const action of report.topActions) {
  console.log(`  P${action.priority}  ${action.title}`);
}

console.log('\nWhat breaks if each scheme falls:');
for (const result of stressTest(fleet, undefined, ['ml-dsa-44', 'slh-dsa-sha2-128s', 'ed25519'])) {
  const stranded = result.stranded.length === 0 ? 'nobody' : result.stranded.join(', ');
  console.log(`  ${result.scheme.padEnd(18)} stranded: ${stranded}`);
}

console.log('\nAnd with Ed25519 withdrawn entirely:');
const emergency = scanFleet(fleet, withdraw(DEFAULT_NETWORK, 'ed25519'));
console.log(explain(emergency));
