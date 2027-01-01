import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand } from '../src/runner.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = resolve(ROOT, 'bin/slim-ctx.mjs');

test('runCommand keeps an argument that contains spaces and quotes', async () => {
  const script = 'process.stdout.write(JSON.stringify(process.argv.slice(1)))';
  const res = await runCommand([process.execPath, '-e', script, 'two words', 'say "hi"']);
  assert.equal(res.exitCode, 0);
  assert.deepEqual(JSON.parse(res.output), ['two words', 'say "hi"']);
});

test('runCommand still treats a single argument as a shell command string', async () => {
  const res = await runCommand([`${JSON.stringify(process.execPath)} -e "process.stdout.write('single ok')"`]);
  assert.equal(res.exitCode, 0);
  assert.equal(res.output, 'single ok');
});

test('runCommand keeps the exit code of an argv command', async () => {
  const res = await runCommand([process.execPath, '-e', 'process.stdout.write("failed"); process.exit(3)']);
  assert.equal(res.exitCode, 3);
  assert.equal(res.output, 'failed');
});

test('runCommand times out with exit code 124 on an argv command', async () => {
  const res = await runCommand([process.execPath, '-e', 'setTimeout(() => {}, 10000)'], { timeoutMs: 300 });
  assert.equal(res.exitCode, 124);
  assert.equal(res.timedOut, true);
});

test('CLI passes an argument with spaces to the wrapped command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'slim-ctx-runner-'));
  try {
    const env = { ...process.env, SLIM_CTX_STATS_PATH: join(dir, 'stats.json') };
    const script = 'process.stdout.write(process.argv[1])';
    const res = spawnSync(process.execPath, [BIN, '--raw', '--', process.execPath, '-e', script, 'hello world'], {
      encoding: 'utf8',
      env,
    });
    assert.equal(res.status, 0);
    assert.equal(res.stdout, 'hello world');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
