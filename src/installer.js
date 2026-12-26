/**
 * Zero-dependency installer that safely adds or removes `slim-ctx` across
 * installed AI coding tools (Claude Code, Claude Desktop, Cursor, VS Code,
 * Windsurf) and optionally installs the project `SKILL.md`.
 *
 * Always creates a `.bak` copy before modifying an existing JSON config and
 * preserves every other key/server untouched.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const MCP_ENTRY = {
  command: 'npx',
  args: ['-y', 'github:GreatJack12/slim-ctx', '--mcp'],
};

const VSCODE_ENTRY = {
  type: 'stdio',
  command: 'npx',
  args: ['-y', 'github:GreatJack12/slim-ctx', '--mcp'],
};

function isProjectDir(cwd) {
  const normalized = resolve(cwd).toLowerCase().replace(/\\/g, '/');
  if (
    /^[a-z]:\/windows(\/|$)/.test(normalized) ||
    normalized === '/' ||
    /^\/(bin|sbin|usr|etc|var|system)(\/|$)/.test(normalized)
  ) {
    return false;
  }
  return (
    existsSync(join(cwd, '.git')) ||
    existsSync(join(cwd, 'package.json')) ||
    existsSync(join(cwd, 'pyproject.toml')) ||
    existsSync(join(cwd, 'Cargo.toml'))
  );
}

export function getToolTargets({ home = homedir(), platform = process.platform, env = process.env, cwd = process.cwd() } = {}) {
  const claudeDesktopPath =
    platform === 'win32'
      ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json')
      : platform === 'darwin'
        ? join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
        : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Claude', 'claude_desktop_config.json');

  const inProject = isProjectDir(cwd);

  return [
    {
      id: 'claude-code',
      name: 'Claude Code',
      kind: 'mcp',
      configPath: join(home, '.claude.json'),
      detectPath: join(home, '.claude'),
      rootKey: 'mcpServers',
      entry: MCP_ENTRY,
    },
    {
      id: 'claude-desktop',
      name: 'Claude Desktop',
      kind: 'mcp',
      configPath: claudeDesktopPath,
      detectPath: dirname(claudeDesktopPath),
      rootKey: 'mcpServers',
      entry: MCP_ENTRY,
    },
    {
      id: 'cursor',
      name: 'Cursor',
      kind: 'mcp',
      configPath: join(home, '.cursor', 'mcp.json'),
      detectPath: join(home, '.cursor'),
      rootKey: 'mcpServers',
      entry: MCP_ENTRY,
    },
    {
      id: 'gemini',
      name: 'Gemini CLI',
      kind: 'mcp',
      configPath: join(home, '.gemini', 'settings.json'),
      detectPath: join(home, '.gemini'),
      rootKey: 'mcpServers',
      entry: MCP_ENTRY,
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      kind: 'mcp',
      configPath: join(home, '.gemini', 'config', 'mcp_config.json'),
      detectPath: join(home, '.gemini', 'antigravity'),
      rootKey: 'mcpServers',
      entry: MCP_ENTRY,
    },
    {
      id: 'vscode',
      name: 'VS Code (workspace)',
      kind: 'mcp',
      configPath: join(cwd, '.vscode', 'mcp.json'),
      detectPath: inProject ? join(cwd, '.vscode') : null,
      rootKey: 'servers',
      entry: VSCODE_ENTRY,
    },
    {
      id: 'windsurf',
      name: 'Windsurf',
      kind: 'mcp',
      configPath: join(home, '.codeium', 'windsurf', 'mcp_config.json'),
      detectPath: join(home, '.codeium', 'windsurf'),
      rootKey: 'mcpServers',
      entry: MCP_ENTRY,
    },
    {
      id: 'skill',
      name: 'Claude / Agent Skill (project)',
      kind: 'skill',
      configPath: join(cwd, '.claude', 'skills', 'slim-ctx', 'SKILL.md'),
      detectPath: inProject ? join(cwd, '.claude') : null,
    },
    {
      id: 'agy-skill',
      name: 'Antigravity Global Skill',
      kind: 'skill',
      configPath: join(home, '.gemini', 'config', 'skills', 'slim-ctx', 'SKILL.md'),
      detectPath: join(home, '.gemini', 'config'),
    },
  ];
}

function readJsonOrEmpty(path) {
  if (!existsSync(path)) return {};
  const raw = readFileSync(path, 'utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function installTarget(target, { dryRun = false } = {}) {
  if (target.kind === 'skill') {
    try {
      const src = join(PACKAGE_ROOT, 'SKILL.md');
      const content = readFileSync(src, 'utf8');
      if (dryRun) return { id: target.id, name: target.name, path: target.configPath, action: 'would-write' };
      mkdirSync(dirname(target.configPath), { recursive: true });
      writeFileSync(target.configPath, content, 'utf8');
      return { id: target.id, name: target.name, path: target.configPath, action: 'installed' };
    } catch (err) {
      return {
        id: target.id,
        name: target.name,
        path: target.configPath,
        action: 'error',
        message: err.message,
      };
    }
  }

  let data;
  try {
    data = readJsonOrEmpty(target.configPath);
  } catch (err) {
    return {
      id: target.id,
      name: target.name,
      path: target.configPath,
      action: 'error',
      message: `Invalid JSON (left untouched): ${err.message}`,
    };
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return {
      id: target.id,
      name: target.name,
      path: target.configPath,
      action: 'error',
      message: 'Config root is not a JSON object (left untouched).',
    };
  }

  const section =
    data[target.rootKey] && typeof data[target.rootKey] === 'object' && !Array.isArray(data[target.rootKey])
      ? data[target.rootKey]
      : {};

  const already = JSON.stringify(section['slim-ctx']) === JSON.stringify(target.entry);
  if (already) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'unchanged' };
  }

  if (dryRun) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'would-update' };
  }

  try {
    mkdirSync(dirname(target.configPath), { recursive: true });
    if (existsSync(target.configPath)) {
      copyFileSync(target.configPath, `${target.configPath}.bak`);
    }
    data[target.rootKey] = { ...section, 'slim-ctx': target.entry };
    writeFileSync(target.configPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    return { id: target.id, name: target.name, path: target.configPath, action: 'installed' };
  } catch (err) {
    return {
      id: target.id,
      name: target.name,
      path: target.configPath,
      action: 'error',
      message: err.message,
    };
  }
}

function uninstallTarget(target, { dryRun = false } = {}) {
  if (target.kind === 'skill') {
    return { id: target.id, name: target.name, path: target.configPath, action: existsSync(target.configPath) ? 'manual-remove' : 'not-found' };
  }
  if (!existsSync(target.configPath)) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'not-found' };
  }
  let data;
  try {
    data = readJsonOrEmpty(target.configPath);
  } catch (err) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'error', message: err.message };
  }
  const section = data?.[target.rootKey];
  if (!section || !Object.prototype.hasOwnProperty.call(section, 'slim-ctx')) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'not-found' };
  }
  if (dryRun) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'would-remove' };
  }
  copyFileSync(target.configPath, `${target.configPath}.bak`);
  delete section['slim-ctx'];
  writeFileSync(target.configPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return { id: target.id, name: target.name, path: target.configPath, action: 'removed' };
}

export function runInstall({ targetIds = [], dryRun = false, envOpts = {} } = {}) {
  const all = getToolTargets(envOpts);
  const selected =
    targetIds.length > 0
      ? all.filter((t) => targetIds.includes(t.id))
      : all.filter((t) => t.detectPath && (existsSync(t.configPath) || existsSync(t.detectPath)));

  if (selected.length === 0) {
    return { detected: false, results: [] };
  }

  return {
    detected: true,
    results: selected.map((t) => installTarget(t, { dryRun })),
  };
}

export function runUninstall({ targetIds = [], dryRun = false, envOpts = {} } = {}) {
  const all = getToolTargets(envOpts);
  const selected = targetIds.length > 0 ? all.filter((t) => targetIds.includes(t.id)) : all;
  return {
    results: selected.map((t) => uninstallTarget(t, { dryRun })),
  };
}
