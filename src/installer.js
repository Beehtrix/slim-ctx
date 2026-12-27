/**
 * Zero-dependency installer that safely adds or removes `slim-ctx` across
 * detected AI coding tools and MCP hosts.
 *
 * Always creates a `.bak` copy before modifying an existing config and
 * preserves every other key/server untouched.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NPX_ARGS = ['-y', 'github:GreatJack12/slim-ctx', '--mcp'];

const MCP_ENTRY = {
  command: 'npx',
  args: NPX_ARGS,
};

const VSCODE_ENTRY = {
  type: 'stdio',
  command: 'npx',
  args: NPX_ARGS,
};

const ZED_ENTRY = {
  command: {
    path: 'npx',
    args: NPX_ARGS,
    env: {},
  },
};

const OPENCODE_ENTRY = {
  type: 'local',
  command: ['npx', ...NPX_ARGS],
};

const CODEX_TOML_RE = /\r?\n?\[mcp_servers\.(?:slim-ctx|"slim-ctx")\][\s\S]*?(?=\r?\n\[|$)/;
const CODEX_TOML_BLOCK = `\n[mcp_servers.slim-ctx]\ncommand = "npx"\nargs = ["-y", "github:GreatJack12/slim-ctx", "--mcp"]\n`;
const HOOK_COMMAND = 'npx -y github:GreatJack12/slim-ctx --hook';
const HOOK_ENTRY = {
  matcher: 'Bash',
  hooks: [{ type: 'command', command: HOOK_COMMAND }],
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

function getAppConfigBase(appName, { home, platform, env }) {
  if (platform === 'win32') {
    return join(env.APPDATA || join(home, 'AppData', 'Roaming'), appName);
  }
  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support', appName);
  }
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), appName);
}

export function getToolTargets({ home = homedir(), platform = process.platform, env = process.env, cwd = process.cwd() } = {}) {
  const claudeDir = getAppConfigBase('Claude', { home, platform, env });
  const vscodeUserDir = join(getAppConfigBase('Code', { home, platform, env }), 'User');
  const zedDir =
    platform === 'win32'
      ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Zed')
      : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'zed');
  const copilotHome = env.COPILOT_HOME || join(home, '.copilot');
  const clinePath = env.CLINE_MCP_SETTINGS_PATH || join(home, '.cline', 'data', 'settings', 'cline_mcp_settings.json');
  const rooDir = join(vscodeUserDir, 'globalStorage', 'rooveterinaryinc.roo-cline', 'settings');
  const opencodeDir = join(home, '.config', 'opencode');
  const codexDir = join(home, '.codex');
  const inProject = isProjectDir(cwd);

  return [
    {
      id: 'claude-code',
      name: 'Claude Code',
      kind: 'mcp',
      configPath: join(home, '.claude.json'),
      detectPath: join(home, '.claude'),
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'claude-hook',
      name: 'Claude Code Auto-Wrap Hook',
      kind: 'claude-hook',
      configPath: join(home, '.claude', 'settings.json'),
      detectPath: null, // opt-in via --target claude-hook
    },
    {
      id: 'claude-desktop',
      name: 'Claude Desktop',
      kind: 'mcp',
      configPath: join(claudeDir, 'claude_desktop_config.json'),
      detectPath: claudeDir,
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'cursor',
      name: 'Cursor',
      kind: 'mcp',
      configPath: join(home, '.cursor', 'mcp.json'),
      detectPath: join(home, '.cursor'),
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'codex',
      name: 'Codex CLI',
      kind: 'toml',
      configPath: join(codexDir, 'config.toml'),
      detectPath: codexDir,
    },
    {
      id: 'gemini',
      name: 'Gemini CLI',
      kind: 'mcp',
      configPath: join(home, '.gemini', 'settings.json'),
      detectPath: join(home, '.gemini'),
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      kind: 'mcp',
      configPath: join(home, '.gemini', 'config', 'mcp_config.json'),
      detectPath: join(home, '.gemini', 'antigravity'),
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'copilot',
      name: 'GitHub Copilot CLI',
      kind: 'mcp',
      configPath: join(copilotHome, 'mcp-config.json'),
      detectPath: copilotHome,
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'vscode',
      name: 'VS Code (workspace)',
      kind: 'mcp',
      configPath: join(cwd, '.vscode', 'mcp.json'),
      detectPath: inProject ? join(cwd, '.vscode') : null,
      rootPath: ['servers'],
      entry: VSCODE_ENTRY,
    },
    {
      id: 'vscode-user',
      name: 'VS Code (user)',
      kind: 'mcp',
      configPath: join(vscodeUserDir, 'mcp.json'),
      detectPath: vscodeUserDir,
      rootPath: ['servers'],
      entry: VSCODE_ENTRY,
    },
    {
      id: 'windsurf',
      name: 'Windsurf',
      kind: 'mcp',
      configPath: join(home, '.codeium', 'windsurf', 'mcp_config.json'),
      detectPath: join(home, '.codeium', 'windsurf'),
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'opencode',
      name: 'OpenCode',
      kind: 'mcp',
      configPath: join(opencodeDir, 'opencode.json'),
      detectPath: opencodeDir,
      rootPath: ['mcp', 'servers'],
      allowComments: true,
      entry: OPENCODE_ENTRY,
    },
    {
      id: 'cline',
      name: 'Cline',
      kind: 'mcp',
      configPath: clinePath,
      detectPath: join(home, '.cline'),
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'roo-code',
      name: 'Roo Code',
      kind: 'mcp',
      configPath: join(rooDir, 'mcp_settings.json'),
      detectPath: rooDir,
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'zed',
      name: 'Zed',
      kind: 'mcp',
      configPath: join(zedDir, 'settings.json'),
      detectPath: zedDir,
      rootPath: ['context_servers'],
      allowComments: true,
      entry: ZED_ENTRY,
    },
    {
      id: 'lmstudio',
      name: 'LM Studio',
      kind: 'mcp',
      configPath: join(home, '.lmstudio', 'mcp.json'),
      detectPath: join(home, '.lmstudio'),
      rootPath: ['mcpServers'],
      entry: MCP_ENTRY,
    },
    {
      id: 'amazonq',
      name: 'Amazon Q Developer',
      kind: 'mcp',
      configPath: join(home, '.aws', 'amazonq', 'mcp.json'),
      detectPath: join(home, '.aws', 'amazonq'),
      rootPath: ['mcpServers'],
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

function stripJsonComments(text) {
  let out = '';
  let inString = false;
  let escape = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      if (i < text.length) out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function readJsonOrEmpty(path, allowComments = false) {
  if (!existsSync(path)) return {};
  const raw = readFileSync(path, 'utf8').trim();
  if (!raw) return {};
  return JSON.parse(allowComments ? stripJsonComments(raw) : raw);
}

function getNestedSection(data, rootPath, create = false) {
  let cursor = data;
  for (const key of rootPath) {
    const val = cursor[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      cursor = val;
    } else if (create) {
      cursor[key] = {};
      cursor = cursor[key];
    } else {
      return null;
    }
  }
  return cursor;
}

function installTomlTarget(target, { dryRun = false } = {}) {
  const existing = existsSync(target.configPath) ? readFileSync(target.configPath, 'utf8') : '';
  if (CODEX_TOML_RE.test(existing)) {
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
    const sep = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
    writeFileSync(target.configPath, `${existing}${sep}${CODEX_TOML_BLOCK}`, 'utf8');
    return { id: target.id, name: target.name, path: target.configPath, action: 'installed' };
  } catch (err) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'error', message: err.message };
  }
}

function uninstallTomlTarget(target, { dryRun = false } = {}) {
  if (!existsSync(target.configPath)) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'not-found' };
  }
  const existing = readFileSync(target.configPath, 'utf8');
  if (!CODEX_TOML_RE.test(existing)) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'not-found' };
  }
  if (dryRun) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'would-remove' };
  }
  try {
    copyFileSync(target.configPath, `${target.configPath}.bak`);
    const updated = existing.replace(CODEX_TOML_RE, '').trimEnd();
    writeFileSync(target.configPath, updated ? `${updated}\n` : '', 'utf8');
    return { id: target.id, name: target.name, path: target.configPath, action: 'removed' };
  } catch (err) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'error', message: err.message };
  }
}

function isSlimCtxHook(entry) {
  return (
    entry &&
    Array.isArray(entry.hooks) &&
    entry.hooks.some((h) => typeof h?.command === 'string' && h.command.includes('slim-ctx') && h.command.includes('--hook'))
  );
}

function installClaudeHook(target, { dryRun = false } = {}) {
  let data;
  try {
    data = readJsonOrEmpty(target.configPath);
  } catch (err) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'error', message: `Invalid JSON (left untouched): ${err.message}` };
  }
  const existing = Array.isArray(data?.hooks?.PreToolUse) ? data.hooks.PreToolUse : [];
  if (existing.some(isSlimCtxHook)) {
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
    data.hooks = data.hooks && typeof data.hooks === 'object' ? data.hooks : {};
    data.hooks.PreToolUse = [...existing, HOOK_ENTRY];
    writeFileSync(target.configPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    return { id: target.id, name: target.name, path: target.configPath, action: 'installed' };
  } catch (err) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'error', message: err.message };
  }
}

function uninstallClaudeHook(target, { dryRun = false } = {}) {
  if (!existsSync(target.configPath)) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'not-found' };
  }
  let data;
  try {
    data = readJsonOrEmpty(target.configPath);
  } catch (err) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'error', message: err.message };
  }
  const existing = Array.isArray(data?.hooks?.PreToolUse) ? data.hooks.PreToolUse : [];
  const filtered = existing.filter((e) => !isSlimCtxHook(e));
  if (filtered.length === existing.length) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'not-found' };
  }
  if (dryRun) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'would-remove' };
  }
  copyFileSync(target.configPath, `${target.configPath}.bak`);
  data.hooks.PreToolUse = filtered;
  writeFileSync(target.configPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return { id: target.id, name: target.name, path: target.configPath, action: 'removed' };
}

function installTarget(target, { dryRun = false } = {}) {
  if (target.kind === 'toml') return installTomlTarget(target, { dryRun });
  if (target.kind === 'claude-hook') return installClaudeHook(target, { dryRun });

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
    data = readJsonOrEmpty(target.configPath, Boolean(target.allowComments));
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

  const rootPath = target.rootPath || ['mcpServers'];
  const existingSection = getNestedSection(data, rootPath, false);
  const already = existingSection && JSON.stringify(existingSection['slim-ctx']) === JSON.stringify(target.entry);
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
    const section = getNestedSection(data, rootPath, true);
    section['slim-ctx'] = target.entry;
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
  if (target.kind === 'toml') return uninstallTomlTarget(target, { dryRun });
  if (target.kind === 'claude-hook') return uninstallClaudeHook(target, { dryRun });

  if (target.kind === 'skill') {
    return { id: target.id, name: target.name, path: target.configPath, action: existsSync(target.configPath) ? 'manual-remove' : 'not-found' };
  }
  if (!existsSync(target.configPath)) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'not-found' };
  }
  let data;
  try {
    data = readJsonOrEmpty(target.configPath, Boolean(target.allowComments));
  } catch (err) {
    return { id: target.id, name: target.name, path: target.configPath, action: 'error', message: err.message };
  }
  const section = getNestedSection(data, target.rootPath || ['mcpServers'], false);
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
