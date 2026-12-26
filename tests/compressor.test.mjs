import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanTerminalText, compressOutput } from '../src/compressor.js';
import { handleRpcMessage } from '../src/mcp.js';
import { buildFixtures } from '../scripts/benchmark.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = resolve(ROOT, 'bin/slim-ctx.mjs');

test('cleanTerminalText strips ANSI codes and collapses CR progress bars', () => {
  const raw = '\x1b[32mDownloading\x1b[0m\r10%\r50%\r100% done\nnext line';
  assert.equal(cleanTerminalText(raw), '100% done\nnext line');
});

test('compresses pytest output by >80% while preserving exact failure and summary', () => {
  const f = buildFixtures().find((x) => x.name.startsWith('pytest'));
  const res = compressOutput(f.raw);
  assert.equal(res.format, 'pytest');
  assert.ok(res.stats.savedPct > 80, `expected >80% saved, got ${res.stats.savedPct}%`);
  assert.match(res.output, /tests\/auth\/test_token\.py:84/);
  assert.match(res.output, /AssertionError: assert 200 == 401/);
  assert.match(res.output, /1 failed, 120 passed/);
  assert.doesNotMatch(res.output, /test_case_50 PASSED/);
});

test('compresses cargo test output while keeping panic file:line and compiling count', () => {
  const f = buildFixtures().find((x) => x.name.startsWith('cargo test'));
  const res = compressOutput(f.raw);
  assert.equal(res.format, 'cargo-test');
  assert.ok(res.stats.savedPct > 75);
  assert.match(res.output, /src\/colors\.rs:142:9/);
  assert.match(res.output, /140 passed; 1 failed/);
  assert.match(res.output, /compiling\/downloading lines omitted/);
});

test('compresses vitest output while keeping assertion failure and totals', () => {
  const f = buildFixtures().find((x) => x.name.startsWith('vitest'));
  const res = compressOutput(f.raw);
  assert.equal(res.format, 'js-test');
  assert.ok(res.stats.savedPct > 70);
  assert.match(res.output, /AssertionError: expected "\/login"/);
  assert.match(res.output, /1 failed \| 80 passed/);
});

test('compresses git log into 1-line commit summaries', () => {
  const f = buildFixtures().find((x) => x.name.startsWith('git log'));
  const res = compressOutput(f.raw);
  assert.equal(res.format, 'git-log');
  assert.ok(res.stats.savedPct > 65);
  assert.match(res.output, /fix\(core\): handle edge case #200/);
  assert.equal(res.output.split('\n').length, 30);
});

test('compresses git diff context while keeping every changed line', () => {
  const f = buildFixtures().find((x) => x.name.startsWith('git diff'));
  const res = compressOutput(f.raw);
  assert.equal(res.format, 'git-diff');
  assert.ok(res.stats.savedPct > 65);
  assert.match(res.output, /\- const timeout = 5000;/);
  assert.match(res.output, /\+ const timeout = config\.timeoutMs \?\? 10000;/);
  assert.match(res.output, /unchanged context lines/);
});

test('compresses NDJSON logs while preserving warn and error lines', () => {
  const f = buildFixtures().find((x) => x.name.startsWith('NDJSON'));
  const res = compressOutput(f.raw);
  assert.equal(res.format, 'json-lines');
  assert.ok(res.stats.savedPct > 90);
  assert.match(res.output, /\[info\] healthcheck ok \(×180\)/);
  assert.match(res.output, /database pool exhausted/);
  assert.match(res.output, /retrying upstream webhook/);
});

test('CLI preserves piped compression and JSON output', () => {
  const sample = Array.from({ length: 40 }, () => 'info ok').join('\n') + '\nERROR: boom at app.js:9\n';
  const out = execFileSync(process.execPath, [BIN, '--json'], { input: sample, encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.match(parsed.output, /ERROR: boom at app\.js:9/);
  assert.match(parsed.output, /repeated 39 more times/);
});

test('MCP server responds to initialize, tools/list, and compress_text', async () => {
  const init = await handleRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'slim-ctx');

  const list = await handleRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    ['run_slim', 'compress_text'],
  );

  const call = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'compress_text',
      arguments: { text: `${'ok\n'.repeat(30)}ERROR: failed at main.py:12` },
    },
  });
  assert.match(call.result.content[0].text, /ERROR: failed at main\.py:12/);
  assert.match(call.result.content[0].text, /repeated 29 more times/);
});
