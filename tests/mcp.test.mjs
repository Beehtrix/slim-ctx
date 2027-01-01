import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { handleRpcMessage } from '../src/mcp.js';

test('initialize reports v1.4.0 and tools/list exposes expand_output', async () => {
  const init = await handleRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.version, '1.4.0');

  const list = await handleRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = list.result.tools.map((t) => t.name);
  assert.deepEqual(names, ['run_slim', 'compress_text', 'compress_file', 'expand_output', 'get_savings']);
  for (const tool of list.result.tools.filter((t) => ['run_slim', 'compress_text', 'compress_file'].includes(t.name))) {
    const limit = tool.inputSchema.properties.maxTokens;
    assert.equal(limit.type, 'integer');
    assert.equal(limit.minimum, 1);
  }
  assert.equal(list.result.tools.find((t) => t.name === 'run_slim').inputSchema.properties.timeoutMs.minimum, 1);
});

test('SLIM_CTX_DISABLE_RUN=1 hides run_slim and blocks direct calls over stdio', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'slim-ctx-no-run-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    {
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'run_slim', arguments: { command: 'echo ran > marker.txt' } },
    },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'compress_text', arguments: { text: 'Error: sample' } } },
  ];
  const cli = fileURLToPath(new URL('../bin/slim-ctx.mjs', import.meta.url));
  const child = spawnSync(process.execPath, [cli, '--mcp'], {
    cwd, encoding: 'utf8', timeout: 10000,
    env: { ...process.env, SLIM_CTX_DISABLE_RUN: '1', SLIM_CTX_STATS_PATH: path.join(cwd, 'stats.json'), SLIM_CTX_DATA_DIR: cwd },
    input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n',
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(fs.existsSync(path.join(cwd, 'marker.txt')), false);
  const replies = child.stdout.trim().split('\n').map((line) => JSON.parse(line));
  const result = (id) => replies.find((reply) => reply.id === id).result;
  assert.deepEqual(result(1).tools.map((tool) => tool.name), ['compress_text', 'compress_file', 'expand_output', 'get_savings']);
  assert.equal(result(2).isError, true);
  assert.match(result(2).content[0].text, /run_slim.*disabled/);
  assert.match(result(3).content[0].text, /Error: sample/);
});

test('invalid maxTokens is rejected before running a command or reading a file', async () => {
  for (const name of ['run_slim', 'compress_file', 'compress_text']) {
    const response = await handleRpcMessage({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name, arguments: { maxTokens: -1 } },
    });
    assert.equal(response.result.isError, true);
    assert.match(response.result.content[0].text, /maxTokens.*positive integer/);
  }
});

test('run_slim validates and forwards timeoutMs', async () => {
  for (const timeoutMs of [0, -1, 1.5, '10']) {
    const response = await handleRpcMessage({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'run_slim', arguments: { command: 'echo ok', timeoutMs } },
    });
    assert.equal(response.result.isError, true);
    assert.match(response.result.content[0].text, /timeoutMs.*positive integer/);
  }

  const response = await handleRpcMessage({
    jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: {
      name: 'run_slim',
      arguments: { command: 'node -e "setTimeout(() => {}, 1000)"', timeoutMs: 20 },
    },
  });
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /exit 124/);
  assert.match(response.result.content[0].text, /timed out after 20ms/);
});

test('maxTokens applies to text and file bodies while keeping the MCP header', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slim-ctx-budget-'));
  const prev = process.env.SLIM_CTX_STATS_PATH;
  process.env.SLIM_CTX_STATS_PATH = path.join(dir, 'stats.json');
  try {
    const text = 'x'.repeat(500) + '\nError: oops';
    const file = path.join(dir, 'example.log');
    fs.writeFileSync(file, text);
    for (const [name, input] of [['compress_text', { text }], ['compress_file', { path: file }]]) {
      const response = await handleRpcMessage({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name, arguments: { ...input, maxTokens: 10 } },
      });
      const [header, body] = response.result.content[0].text.split('\n\n');
      assert.match(header, /^\[slim-ctx:/);
      assert.ok(body.length <= 40);
      assert.match(body, /Error: oops/);
    }
  } finally {
    if (prev === undefined) delete process.env.SLIM_CTX_STATS_PATH;
    else process.env.SLIM_CTX_STATS_PATH = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('compress_text buffers raw output and expand_output searches and slices omitted lines', async () => {
  const lines = [];
  for (let i = 1; i <= 12; i += 1) {
    lines.push(`Module ${i} tests passed`);
  }
  lines.push('AssertionError: expected 200 to equal 401');
  const raw = lines.join('\n');

  const compressed = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'compress_text', arguments: { text: raw } },
  });
  const text = compressed.result.content[0].text;
  assert.match(text, /\.\.\. \(12 passing lines omitted\)/);
  assert.match(text, /AssertionError: expected 200 to equal 401/);
  const match = /raw: (run-\d+)/.exec(text);
  assert.ok(match, 'compressed output should include raw run id hint');
  const rawId = match[1];

  const searched = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'expand_output', arguments: { id: rawId, query: 'Module 7' } },
  });
  assert.match(searched.result.content[0].text, /7: Module 7 tests passed/);

  const sliced = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'expand_output', arguments: { id: rawId, startLine: 11, endLine: 13 } },
  });
  assert.match(sliced.result.content[0].text, /11: Module 11 tests passed/);
  assert.match(sliced.result.content[0].text, /13: AssertionError: expected 200 to equal 401/);

  const missing = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'expand_output', arguments: { id: 'run-999999' } },
  });
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /Unknown raw run id/);
});

test('expand_output accepts regex and context options', async () => {
  const compressed = await handleRpcMessage({
    jsonrpc: '2.0', id: 8, method: 'tools/call',
    params: { name: 'compress_text', arguments: { text: 'alpha\nnoise\nError: 42\ncontext' } },
  });
  const id = /raw: (run-\d+)/.exec(compressed.result.content[0].text)[1];
  const found = await handleRpcMessage({
    jsonrpc: '2.0', id: 9, method: 'tools/call',
    params: { name: 'expand_output', arguments: { id, query: '^error:', regex: true, context: 1 } },
  });
  assert.match(found.result.content[0].text, /3: Error: 42/);
  assert.match(found.result.content[0].text, /2: noise/);
  const invalid = await handleRpcMessage({
    jsonrpc: '2.0', id: 10, method: 'tools/call',
    params: { name: 'expand_output', arguments: { id, query: '[', regex: true } },
  });
  assert.equal(invalid.result.isError, true);
  assert.match(invalid.result.content[0].text, /Invalid regex/);
});

test('compress_file reads only the trailing chunk of a large file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slim-ctx-mcp-'));
  const filePath = path.join(dir, 'big.log');
  try {
    const padding = 'INFO old noise line\n'.repeat(200);
    const tail = [
      'Module A tests passed',
      'Module B tests passed',
      'Module C tests passed',
      'Module D tests passed',
      'Error: final failure marker',
    ].join('\n');
    fs.writeFileSync(filePath, padding + tail, 'utf8');

    const res = await handleRpcMessage({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'compress_file', arguments: { path: filePath, tailLines: 5 } },
    });
    const out = res.result.content[0].text;
    assert.match(out, /Error: final failure marker/);
    assert.doesNotMatch(out, /old noise line/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('every MCP tool and schema property includes descriptions and annotations', async () => {
  const list = await handleRpcMessage({ jsonrpc: '2.0', id: 99, method: 'tools/list' });
  for (const tool of list.result.tools) {
    assert.ok(tool.title?.trim(), `${tool.name} missing title`);
    assert.ok(tool.description?.trim(), `${tool.name} missing description`);
    assert.ok(tool.annotations && typeof tool.annotations.readOnlyHint === 'boolean', `${tool.name} missing annotations`);
    assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} should set additionalProperties: false`);
    for (const [prop, schema] of Object.entries(tool.inputSchema.properties)) {
      assert.ok(schema.description?.trim(), `${tool.name}.${prop} missing description`);
    }
  }
});

test('expand_output listRuns lists buffered runs without returning raw text', async () => {
  const text = ['first secret-looking line', 'second line', 'ERROR: third line'].join('\n');
  const compressed = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 30,
    method: 'tools/call',
    params: { name: 'compress_text', arguments: { text, format: 'generic' } },
  });
  const rawId = /raw: (run-\d+)/.exec(compressed.result.content[0].text)?.[1];
  assert.ok(rawId);

  const listed = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 31,
    method: 'tools/call',
    params: { name: 'expand_output', arguments: { listRuns: true } },
  });
  assert.equal(listed.result.isError, undefined);
  const out = listed.result.content[0].text;
  const line = out.split('\n').find((l) => l.startsWith(`${rawId} `));
  assert.ok(line, `list should include ${rawId}: ${out}`);
  assert.match(line, /3 lines · \d+ bytes · format generic/);
  assert.doesNotMatch(out, /secret-looking|ERROR: third/);

  // Without listRuns the default behavior is unchanged
  const expanded = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 32,
    method: 'tools/call',
    params: { name: 'expand_output', arguments: { id: rawId, query: 'third' } },
  });
  assert.match(expanded.result.content[0].text, /ERROR: third line/);
});

test('redacted runs keep credentials out of MCP results, history and labels', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slim-redact-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'log.txt');
  const text = 'ERROR secret=fake-value';
  fs.writeFileSync(file, text);
  const call = async (name, args) => (await handleRpcMessage({
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  })).result.content[0].text;
  for (const [name, args] of [
    ['compress_text', { text }], ['compress_file', { path: file }], ['run_slim', { command: 'echo ' + text }],
  ]) {
    const out = await call(name, { ...args, redact: true });
    assert.match(out, /secret=\[REDACTED\]/);
    const expanded = await call('expand_output', { query: 'ERROR' });
    assert.match(expanded, /secret=\[REDACTED\]/);
    assert.doesNotMatch(out + expanded + await call('expand_output', { listRuns: true }), /fake-value/);
  }
});
