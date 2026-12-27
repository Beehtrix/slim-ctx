import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInstall, runUninstall } from '../src/installer.js';

function makeEnv() {
  const root = mkdtempSync(join(tmpdir(), 'slim-ctx-inst-'));
  const home = join(root, 'home');
  const cwd = join(root, 'proj');
  mkdirSync(join(home, '.cursor'), { recursive: true });
  mkdirSync(join(home, '.claude'), { recursive: true });
  mkdirSync(cwd, { recursive: true });
  return { root, home, cwd, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('init detects AI tools, backs up existing config, preserves other servers, and is idempotent', () => {
  const { home, cwd, cleanup } = makeEnv();
  try {
    const cursorCfg = join(home, '.cursor', 'mcp.json');
    writeFileSync(cursorCfg, JSON.stringify({ mcpServers: { other: { command: 'echo' } } }, null, 2));

    const envOpts = { home, cwd, platform: 'linux', env: {} };

    // Dry run touches nothing
    const dry = runInstall({ dryRun: true, envOpts });
    assert.ok(dry.detected);
    assert.ok(dry.results.some((r) => r.id === 'cursor' && r.action === 'would-update'));
    assert.equal(existsSync(`${cursorCfg}.bak`), false);

    // Real install writes slim-ctx and keeps `other`
    const first = runInstall({ envOpts });
    assert.ok(first.results.some((r) => r.id === 'cursor' && r.action === 'installed'));
    assert.ok(existsSync(`${cursorCfg}.bak`));
    const after = JSON.parse(readFileSync(cursorCfg, 'utf8'));
    assert.equal(after.mcpServers.other.command, 'echo');
    assert.equal(after.mcpServers['slim-ctx'].command, 'npx');

    // Second run is idempotent
    const second = runInstall({ envOpts });
    assert.ok(second.results.some((r) => r.id === 'cursor' && r.action === 'unchanged'));

    // Uninstall removes only slim-ctx
    const removed = runUninstall({ envOpts });
    assert.ok(removed.results.some((r) => r.id === 'cursor' && r.action === 'removed'));
    const post = JSON.parse(readFileSync(cursorCfg, 'utf8'));
    assert.equal(post.mcpServers.other.command, 'echo');
    assert.equal(post.mcpServers['slim-ctx'], undefined);
  } finally {
    cleanup();
  }
});

test('init refuses to overwrite invalid JSON config', () => {
  const { home, cwd, cleanup } = makeEnv();
  try {
    const cursorCfg = join(home, '.cursor', 'mcp.json');
    writeFileSync(cursorCfg, '{ broken json');
    const res = runInstall({ targetIds: ['cursor'], envOpts: { home, cwd, platform: 'linux', env: {} } });
    assert.equal(res.results[0].action, 'error');
    assert.equal(readFileSync(cursorCfg, 'utf8'), '{ broken json');
  } finally {
    cleanup();
  }
});

test('init detects Gemini CLI and Antigravity and skips project skill outside a project dir', () => {
  const { home, cwd, cleanup } = makeEnv();
  try {
    mkdirSync(join(home, '.gemini', 'antigravity'), { recursive: true });
    mkdirSync(join(home, '.gemini', 'config'), { recursive: true });
    mkdirSync(join(cwd, '.claude'), { recursive: true }); // no .git or package.json

    const res = runInstall({ envOpts: { home, cwd, platform: 'win32', env: { APPDATA: join(home, 'AppData') } } });
    const ids = res.results.map((r) => r.id);
    assert.ok(ids.includes('gemini'));
    assert.ok(ids.includes('antigravity'));
    assert.ok(ids.includes('agy-skill'));
    assert.ok(!ids.includes('skill'), 'should not auto-write project skill outside a project folder');
  } finally {
    cleanup();
  }
});

test('init detects Codex TOML, OpenCode nested mcp.servers, Zed, LM Studio, Copilot, Cline, Roo, Amazon Q, and VS Code user', () => {
  const { home, cwd, cleanup } = makeEnv();
  try {
    const appData = join(home, 'AppData', 'Roaming');
    mkdirSync(join(home, '.codex'), { recursive: true });
    writeFileSync(join(home, '.codex', 'config.toml'), 'model = "o4-mini"\n');
    mkdirSync(join(home, '.config', 'opencode'), { recursive: true });
    mkdirSync(join(appData, 'Zed'), { recursive: true });
    writeFileSync(
      join(appData, 'Zed', 'settings.json'),
      '// Zed settings\n{\n  "theme": "One Dark",\n  "url": "https://example.com",\n}\n',
    );
    mkdirSync(join(appData, 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'settings'), { recursive: true });
    mkdirSync(join(home, '.lmstudio'), { recursive: true });
    mkdirSync(join(home, '.copilot'), { recursive: true });
    mkdirSync(join(home, '.cline'), { recursive: true });
    mkdirSync(join(home, '.aws', 'amazonq'), { recursive: true });

    const envOpts = { home, cwd, platform: 'win32', env: { APPDATA: appData } };
    const first = runInstall({ envOpts });
    const ids = first.results.map((r) => r.id);
    for (const expected of ['codex', 'opencode', 'zed', 'vscode-user', 'roo-code', 'lmstudio', 'copilot', 'cline', 'amazonq']) {
      assert.ok(ids.includes(expected), `expected ${expected} to be detected`);
    }

    // Codex TOML preserves existing lines and is idempotent
    const codexToml = readFileSync(join(home, '.codex', 'config.toml'), 'utf8');
    assert.match(codexToml, /model = "o4-mini"/);
    assert.match(codexToml, /\[mcp_servers\.slim-ctx\]/);
    const second = runInstall({ targetIds: ['codex'], envOpts });
    assert.equal(second.results[0].action, 'unchanged');

    // OpenCode uses nested mcp.servers + command array
    const opencode = JSON.parse(readFileSync(join(home, '.config', 'opencode', 'opencode.json'), 'utf8'));
    assert.equal(opencode.mcp.servers['slim-ctx'].type, 'local');
    assert.ok(Array.isArray(opencode.mcp.servers['slim-ctx'].command));

    // Zed uses context_servers with command.path
    const zed = JSON.parse(readFileSync(join(appData, 'Zed', 'settings.json'), 'utf8'));
    assert.equal(zed.context_servers['slim-ctx'].command.path, 'npx');

    // Uninstall removes Codex TOML block and keeps existing config
    runUninstall({ targetIds: ['codex', 'opencode', 'zed'], envOpts });
    assert.doesNotMatch(readFileSync(join(home, '.codex', 'config.toml'), 'utf8'), /slim-ctx/);
    assert.match(readFileSync(join(home, '.codex', 'config.toml'), 'utf8'), /model = "o4-mini"/);
    const opencodeAfter = JSON.parse(readFileSync(join(home, '.config', 'opencode', 'opencode.json'), 'utf8'));
    assert.equal(opencodeAfter.mcp.servers['slim-ctx'], undefined);
  } finally {
    cleanup();
  }
});

test('init installs project SKILL.md when requested', () => {
  const { home, cwd, cleanup } = makeEnv();
  try {
    const res = runInstall({ targetIds: ['skill'], envOpts: { home, cwd, platform: 'linux', env: {} } });
    assert.equal(res.results[0].action, 'installed');
    const skillPath = join(cwd, '.claude', 'skills', 'slim-ctx', 'SKILL.md');
    assert.ok(existsSync(skillPath));
    assert.match(readFileSync(skillPath, 'utf8'), /name:\s*slim-ctx/);
  } finally {
    cleanup();
  }
});
