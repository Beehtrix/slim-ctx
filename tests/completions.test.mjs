import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMANDS, FLAGS, FORMATS, SHELLS } from '../src/cli-metadata.js';

const BIN = fileURLToPath(new URL('../bin/slim-ctx.mjs', import.meta.url));

function withCli(fn) {
  const root = mkdtempSync(join(tmpdir(), 'slim-ctx-completions-'));
  const home = join(root, 'home');
  const data = join(root, 'data');
  mkdirSync(home);
  mkdirSync(data);
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    USERPROFILE: home,
    SLIM_CTX_DATA_DIR: data,
    SLIM_CTX_STATS_PATH: join(data, 'stats.json'),
    SLIM_CTX_UPDATE_PATH: join(data, 'update.json'),
  };
  try {
    fn((...args) => spawnSync(process.execPath, [BIN, ...args], {
      cwd: root, env, input: '', encoding: 'utf8', timeout: 5000,
    }));
    assert.deepEqual(readdirSync(home), []);
    assert.deepEqual(readdirSync(data), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('all four completion scripts contain the same commands, flags and formats as help', () => withCli((run) => {
  const help = run('--help');
  assert.equal(help.status, 0, help.stderr);
  for (const command of Object.keys(COMMANDS)) assert.ok(help.stdout.includes('slim-ctx ' + command + ' '));
  for (const [names] of FLAGS) for (const name of names) assert.ok(help.stdout.includes(name), name);
  for (const fmt of FORMATS) assert.ok(help.stdout.includes(fmt), fmt);
  for (const name of ['--since', '--csv', '--regex', '--mcp', '--hook', '-t', '--target', '--timeout', '--drop-pattern', '--redact']) {
    assert.ok(FLAGS.some(([names]) => names.includes(name)), name);
  }

  const registrations = {
    bash: 'complete -F _slim_ctx slim-ctx',
    zsh: 'compdef _slim_ctx slim-ctx',
    fish: 'complete -c slim-ctx',
    pwsh: 'Register-ArgumentCompleter -Native -CommandName slim-ctx',
  };
  for (const shell of SHELLS) {
    const result = run('completions', shell);
    assert.equal(result.status, 0, shell + ': ' + result.stderr);
    assert.equal(result.stderr, '');
    assert.ok(result.stdout.startsWith(shell === 'zsh' ? '#compdef' : shell === 'bash' ? '_slim_ctx()' :
      shell === 'fish' ? 'function ' : 'Register-ArgumentCompleter'));
    assert.ok(result.stdout.includes(registrations[shell]), shell);
    assert.ok(result.stdout.endsWith('\n'));
    assert.equal(run('completions', shell).stdout, result.stdout);
    for (const value of [...Object.keys(COMMANDS), ...FORMATS, ...SHELLS]) {
      assert.ok(result.stdout.includes(value), shell + ': ' + value);
    }
    for (const [names] of FLAGS) for (const name of names) {
      const spelling = shell === 'fish'
        ? (name.startsWith('--') ? '-l ' + name.slice(2) : '-s ' + name.slice(1))
        : name;
      assert.ok(result.stdout.includes(spelling), shell + ': ' + spelling);
    }
    assert.doesNotMatch(result.stdout, /Usage:|\[slim-ctx:|rawTokens|savedTokens/);
  }
}));

test('invalid completion arguments fail cleanly without executing commands or changing data', () => withCli((run) => {
  for (const args of [[], ['tcsh'], ['--mcp'], ['--hook'], ['init'], ['bash', '--raw'], ['bash', 'extra']]) {
    const result = run('completions', ...args);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /completions requires one of: bash, zsh, fish, pwsh/);
  }
  assert.equal(run('completions', '-h').status, 0);
  assert.match(run('completions', '--help').stdout, /completions <bash\|zsh\|fish\|pwsh>/);
}));
