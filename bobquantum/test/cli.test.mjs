import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

function run(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [cli, ...args], { timeout: 120_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr });
    });
  });
}

describe('cli', () => {
  it('prints help and lists every scheme', async () => {
    const { code, stdout } = await run(['--help']);
    assert.equal(code, 0);
    assert.match(stdout, /post-quantum recovery keys for Solana/);
    assert.match(stdout, /slh-dsa-sha2-128f/);
  });

  it('tabulates the scheme catalogue', async () => {
    const { code, stdout } = await run(['schemes']);
    assert.equal(code, 0);
    assert.match(stdout, /falcon-512/);
    assert.match(stdout, /fips204-context/);
    assert.match(stdout, /length-prefixed-framing/);
  });

  it('explains a footprint and names the ceiling it needs', async () => {
    const { code, stdout } = await run(['size', 'falcon-512']);
    assert.equal(code, 0);
    assert.match(stdout, /register requires transaction v1/);
    assert.match(stdout, /recover\s+fits a legacy transaction/);
  });

  it('runs a full drill and rejects the replay', async () => {
    const { code, stdout, stderr } = await run(['drill', 'falcon-512']);
    assert.equal(code, 0, stderr);
    assert.match(stdout, /all required rules passed/);
    assert.match(stdout, /the same bytes buy nothing/);
    assert.match(stdout, /no recovery account/);
    assert.match(stdout, /rejected by/);
  });

  it('scans a demo fleet', async () => {
    const { code, stdout } = await run(['scan']);
    assert.equal(code, 0);
    assert.match(stdout, /survive an Ed25519 withdrawal/);
    assert.match(stdout, /Treasury/);
  });

  it('stress-tests every scheme', async () => {
    const { code, stdout } = await run(['stress']);
    assert.equal(code, 0);
    assert.match(stdout, /withdrawn scheme/);
    assert.match(stdout, /hash-based backup/);
  });

  it('survives a closed pipe (the `| head` case)', async () => {
    const result = await new Promise((resolve) => {
      execFile(
        'sh',
        ['-c', `${JSON.stringify(process.execPath)} ${JSON.stringify(cli)} size | head -5`],
        { timeout: 60_000 },
        (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }),
      );
    });
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Transaction footprint/);
    assert.ok(!/EPIPE/.test(result.stderr), `EPIPE leaked: ${result.stderr}`);
  });

  it('exits non-zero on an unknown command', async () => {
    const { code, stdout } = await run(['frobnicate']);
    assert.equal(code, 1);
    assert.match(stdout, /unknown command/);
  });
});
