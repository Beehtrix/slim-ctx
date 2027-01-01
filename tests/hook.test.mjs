import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handlePreToolUseHook, rewriteCommandForHook } from '../src/hook.js';
import { runInstall, runUninstall } from '../src/installer.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = resolve(ROOT, 'bin/slim-ctx.mjs');

test('rewriteCommandForHook wraps noisy single commands and skips unsafe/already-wrapped ones', () => {
  assert.equal(rewriteCommandForHook('pytest -v'), 'slim-ctx -- pytest -v');
  assert.equal(rewriteCommandForHook('uv run pytest -q tests/'), 'slim-ctx -- uv run pytest -q tests/');
  assert.equal(rewriteCommandForHook('bun test'), 'slim-ctx -- bun test');
  assert.equal(rewriteCommandForHook('deno test'), 'slim-ctx -- deno test');
  assert.equal(rewriteCommandForHook('mypy src/'), 'slim-ctx -- mypy src/');
  assert.equal(rewriteCommandForHook('cargo test'), 'slim-ctx -- cargo test');
  assert.equal(rewriteCommandForHook('go test ./...'), 'slim-ctx -- go test ./...');
  assert.equal(rewriteCommandForHook('npm test'), 'slim-ctx -- npm test');
  assert.equal(rewriteCommandForHook('dotnet build'), 'slim-ctx -- dotnet build');
  assert.equal(rewriteCommandForHook('git log -n 30'), 'slim-ctx -- git log -n 30');
  assert.equal(rewriteCommandForHook('docker logs api --tail 500'), 'slim-ctx -- docker logs api --tail 500');
  assert.equal(rewriteCommandForHook('git status'), 'slim-ctx -- git status');
  assert.equal(rewriteCommandForHook('rg "TODO" src/'), 'slim-ctx -- rg "TODO" src/');

  // Must leave these untouched
  assert.equal(rewriteCommandForHook('slim-ctx -- pytest -v'), null);
  assert.equal(rewriteCommandForHook('pytest -v | head -n 20'), null);
  assert.equal(rewriteCommandForHook('npm test && echo done'), null);
  assert.equal(rewriteCommandForHook('vitest --watch'), null);
  assert.equal(rewriteCommandForHook('docker logs -f api'), null);
  assert.equal(rewriteCommandForHook('git log --oneline -n 10'), null);
  assert.equal(rewriteCommandForHook('ls -la'), null);
});

test('handlePreToolUseHook returns valid Claude Code updatedInput JSON and ignores non-Bash', () => {
  assert.equal(handlePreToolUseHook({ tool_name: 'Read', tool_input: { file_path: 'a.js' } }), null);
  const res = handlePreToolUseHook({
    tool_name: 'Bash',
    tool_input: { command: 'pytest -v', description: 'run tests' },
  });
  assert.equal(res.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(res.hookSpecificOutput.permissionDecision, 'allow');
  assert.equal(res.hookSpecificOutput.updatedInput.command, 'slim-ctx -- pytest -v');
  assert.equal(res.hookSpecificOutput.updatedInput.description, 'run tests');

  // End-to-end CLI --hook mode handles valid and malformed JSON safely
  const out = execFileSync(process.execPath, [BIN, '--hook'], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'cargo test' } }),
    encoding: 'utf8',
  });
  assert.equal(JSON.parse(out).hookSpecificOutput.updatedInput.command, 'slim-ctx -- cargo test');

  const bad = execFileSync(process.execPath, [BIN, '--hook'], {
    input: '{ not json',
    encoding: 'utf8',
  });
  assert.equal(bad, '');
});

test('claude-hook installer adds PreToolUse hook idempotently and uninstalls cleanly', () => {
  const root = mkdtempSync(join(tmpdir(), 'slim-ctx-hook-'));
  try {
    const home = join(root, 'home');
    mkdirSync(join(home, '.claude'), { recursive: true });
    const settingsPath = join(home, '.claude', 'settings.json');
    writeFileSync(
      settingsPath,
      JSON.stringify({
        permissions: { allow: ['Bash(git status)'] },
        hooks: { PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'echo ok' }] }] },
      }),
    );

    const envOpts = { home, cwd: root, platform: 'linux', env: {} };
    const first = runInstall({ targetIds: ['claude-hook'], envOpts });
    assert.equal(first.results[0].action, 'installed');

    const after = JSON.parse(readFileSync(settingsPath, 'utf8'));
    assert.equal(after.permissions.allow[0], 'Bash(git status)');
    assert.equal(after.hooks.PreToolUse.length, 2);

    const second = runInstall({ targetIds: ['claude-hook'], envOpts });
    assert.equal(second.results[0].action, 'unchanged');

    const removed = runUninstall({ targetIds: ['claude-hook'], envOpts });
    assert.equal(removed.results[0].action, 'removed');
    const post = JSON.parse(readFileSync(settingsPath, 'utf8'));
    assert.equal(post.hooks.PreToolUse.length, 1);
    assert.equal(post.hooks.PreToolUse[0].matcher, 'Write');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('wraps supported batch commands but skips interactive and compound variants', () => {
  for (const cmd of [
    'bazel build //app:main', 'bazel test //...', 'npx playwright test',
    'zig build', 'zig test src/main.zig', 'cypress run', 'npx cypress run',
    'mix compile', 'mix test', 'curl -v https://example.org', 'curl --verbose https://example.org',
  ]) {
    assert.equal(rewriteCommandForHook(cmd), 'slim-ctx -- ' + cmd);
  }
  for (const cmd of [
    'bazel run //app', 'zig build --watch', 'zig build-exe main.zig',
    'cypress open', 'cypress run --headed', 'npx playwright test --ui',
    'mix test --watch=true', 'mix compile && mix test', 'curl -v example.org | head',
    'curl example.org', 'bazel test //... --follow',
  ]) {
    assert.equal(rewriteCommandForHook(cmd), null, cmd);
  }
});
