import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHELLS } from '../src/cli-metadata.js';

const BIN = fileURLToPath(new URL('../bin/slim-ctx.mjs', import.meta.url));

function withCli(fn) {
  const root = mkdtempSync(join(tmpdir(), 'slim-ctx-no-color-'));
  const home = join(root, 'home');
  const data = join(root, 'data');
  mkdirSync(home);
  mkdirSync(data);
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    APPDATA: join(home, 'AppData', 'Roaming'),
    SLIM_CTX_DATA_DIR: data,
    SLIM_CTX_STATS_PATH: join(data, 'stats.json'),
    SLIM_CTX_UPDATE_PATH: join(data, 'update.json'),
  };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  if (process.env.ComSpec) env.ComSpec = process.env.ComSpec;
  try {
    fn((args, { input = '', noColor = true } = {}) => {
      const result = spawnSync(process.execPath, [BIN, ...args], {
        cwd: root,
        env: { ...env, ...(noColor ? { NO_COLOR: '1' } : {}) },
        input,
        encoding: 'utf8',
        timeout: 5000,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      return result;
    }, data, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function assertPlain(result) {
  assert.ok(result.stdout.trim(), 'expected command output');
  assert.doesNotMatch(result.stdout, /\x1b|\x9b/);
  assert.doesNotMatch(result.stderr, /\x1b|\x9b/);
}

test('NO_COLOR CLI reports, help, formats and shell completions stay plain', () => withCli((run) => {
  const compressed = run(['--format', 'generic', '--no-stats'], {
    input: '\x1b[31mERROR: failed check\x1b[0m\n',
  });
  assertPlain(compressed);
  assert.match(compressed.stdout, /ERROR: failed check/);

  for (const args of [['stats'], ['stats', '--json'], ['stats', '--csv'], ['doctor'], ['doctor', '--json']]) {
    assertPlain(run(args));
  }

  const help = run(['--help']);
  assertPlain(help);
  assert.match(help.stdout, /--format/);
  assert.match(help.stdout, /generic/);

  for (const shell of SHELLS) {
    assertPlain(run(['completions', shell]));
  }
}));

test('NO_COLOR expand strips terminal escapes without changing saved raw output', () => withCli((run, data) => {
  const sample = 'first line\n\x1b[31mERROR: failed check\x1b[0m\nlast line\n';
  run(['--no-stats'], { input: sample });

  for (const args of [['expand'], ['expand', '--query', 'ERROR'], ['expand', '--lines', '2']]) {
    const expanded = run(args);
    assertPlain(expanded);
    assert.match(expanded.stdout, /2: ERROR: failed check/);
  }

  assert.equal(readFileSync(join(data, 'last-run.txt'), 'utf8'), sample);
  const rawExpansion = run(['expand', '--lines', '2'], { noColor: false });
  assert.match(rawExpansion.stdout, /\x1b\[31mERROR: failed check\x1b\[0m/);
  assert.equal(run(['--raw'], { input: sample }).stdout, sample);
}));

test('wrapped commands receive NO_COLOR=1 even if the parent did not set it', () => withCli((run, _data, root) => {
  const script = join(root, 'check-env.cjs');
  writeFileSync(script, 'process.stdout.write(process.env.NO_COLOR ?? "missing");\n');

  for (const noColor of [true, false]) {
    assert.equal(run(['--raw', '--', process.execPath, script], { noColor }).stdout, '1');
  }
}));
