/**
 * Safe, zero-dependency update checker and cache-refresher for slim-ctx.
 *
 * Never silently downloads or executes remote code in the background.
 * Supports:
 *   - Checking GitHub `main` HEAD (with 24h local cache so API limits stay happy)
 *   - Clearing ONLY slim-ctx's own `_npx` cache folder so the next run fetches latest
 *   - Fast-forward `git pull` when running from a local git clone
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = 'GreatJack12/slim-ctx';
export const BRANCH = 'main';
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function getUpdateStatePath() {
  return process.env.SLIM_CTX_UPDATE_PATH || join(homedir(), '.slim-ctx', 'update.json');
}

export function loadUpdateState() {
  try {
    const raw = readFileSync(getUpdateStatePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveUpdateState(patch) {
  const path = getUpdateStatePath();
  try {
    const next = { ...loadUpdateState(), ...patch };
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(next, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function getLocalVersionInfo({ pkgRoot = PACKAGE_ROOT } = {}) {
  let version = '0.0.0';
  try {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    if (pkg.version) version = String(pkg.version);
  } catch {
    // ignore
  }

  let installMode = 'local';
  let sha = null;
  const normalized = pkgRoot.toLowerCase().replace(/\\/g, '/');

  if (existsSync(join(pkgRoot, '.git'))) {
    installMode = 'git';
    try {
      sha = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: pkgRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      sha = null;
    }
  } else if (normalized.includes('/_npx/')) {
    installMode = 'npx';
    sha = loadUpdateState().installedSha || null;
  } else if (normalized.includes('/node_modules/slim-ctx')) {
    installMode = 'global';
    sha = loadUpdateState().installedSha || null;
  } else {
    sha = loadUpdateState().installedSha || null;
  }

  return {
    version,
    installMode,
    sha,
    shortSha: sha ? sha.slice(0, 7) : null,
    pkgRoot,
  };
}

function isAncestor(pkgRoot, maybeAncestorSha, headSha) {
  if (!pkgRoot || !maybeAncestorSha || !headSha) return false;
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', maybeAncestorSha, headSha], {
      cwd: pkgRoot,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function computeUpdateAvailable(localInfo, remoteSha) {
  if (!remoteSha || !localInfo.sha || remoteSha === localInfo.sha) return false;
  if (localInfo.installMode === 'git' && isAncestor(localInfo.pkgRoot, remoteSha, localInfo.sha)) {
    return false;
  }
  return true;
}

export function getCachedUpdateInfo(localInfo = getLocalVersionInfo()) {
  const state = loadUpdateState();
  const remoteSha = typeof state.remoteSha === 'string' ? state.remoteSha : null;
  const updateAvailable = computeUpdateAvailable(localInfo, remoteSha);
  return {
    ok: Boolean(remoteSha),
    cached: true,
    checkedAt: state.checkedAt || null,
    installMode: localInfo.installMode,
    localVersion: localInfo.version,
    localSha: localInfo.sha,
    localShortSha: localInfo.shortSha,
    remoteSha,
    remoteShortSha: remoteSha ? remoteSha.slice(0, 7) : null,
    remoteMessage: state.remoteMessage || null,
    remoteDate: state.remoteDate || null,
    updateAvailable,
  };
}

export async function checkForUpdate({
  force = false,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
  pkgRoot = PACKAGE_ROOT,
} = {}) {
  const localInfo = getLocalVersionInfo({ pkgRoot });
  const state = loadUpdateState();

  if (!force && state.checkedAt && state.remoteSha) {
    const age = Date.now() - new Date(state.checkedAt).getTime();
    if (Number.isFinite(age) && age >= 0 && age < CHECK_INTERVAL_MS) {
      return getCachedUpdateInfo(localInfo);
    }
  }

  if (typeof fetchImpl !== 'function') {
    return {
      ...getCachedUpdateInfo(localInfo),
      ok: false,
      error: 'Fetch API unavailable in this Node runtime.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${REPO}/commits/${BRANCH}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'slim-ctx-updater',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ...getCachedUpdateInfo(localInfo),
        ok: false,
        error: `GitHub API returned HTTP ${res.status}`,
      };
    }
    const data = await res.json();
    const remoteSha = typeof data?.sha === 'string' ? data.sha : null;
    const remoteMessage = typeof data?.commit?.message === 'string' ? data.commit.message.split('\n')[0] : null;
    const remoteDate = typeof data?.commit?.committer?.date === 'string' ? data.commit.committer.date : null;
    const checkedAt = new Date().toISOString();

    if (remoteSha) {
      saveUpdateState({ checkedAt, remoteSha, remoteMessage, remoteDate });
    }

    const updateAvailable = computeUpdateAvailable(localInfo, remoteSha);
    return {
      ok: Boolean(remoteSha),
      cached: false,
      checkedAt,
      installMode: localInfo.installMode,
      localVersion: localInfo.version,
      localSha: localInfo.sha,
      localShortSha: localInfo.shortSha,
      remoteSha,
      remoteShortSha: remoteSha ? remoteSha.slice(0, 7) : null,
      remoteMessage,
      remoteDate,
      updateAvailable,
    };
  } catch (err) {
    return {
      ...getCachedUpdateInfo(localInfo),
      ok: false,
      error: err?.name === 'AbortError' ? 'Update check timed out.' : err?.message || 'Network error.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function findNpxRoot() {
  try {
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const cacheDir = execFileSync(npmCmd, ['config', 'get', 'cache'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: process.platform === 'win32',
    }).trim();
    if (cacheDir) return join(cacheDir, '_npx');
  } catch {
    // Fallback below
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    return join(localAppData, 'npm-cache', '_npx');
  }
  return join(homedir(), '.npm', '_npx');
}

/**
 * Finds only `_npx/<hash>` folders whose installed package is `slim-ctx`.
 */
export function findSlimCtxNpxDirs(npxRoot = findNpxRoot()) {
  if (!npxRoot || !existsSync(npxRoot)) return [];
  const matches = [];
  let entries;
  try {
    entries = readdirSync(npxRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const pkgJsonPath = join(npxRoot, entry.name, 'node_modules', 'slim-ctx', 'package.json');
    if (!existsSync(pkgJsonPath)) continue;
    try {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
      if (pkg?.name === 'slim-ctx') {
        matches.push(join(npxRoot, entry.name));
      }
    } catch {
      // Skip unreadable directories
    }
  }
  return matches;
}

export async function performUpdate({
  fetchImpl = globalThis.fetch,
  npxRoot = undefined,
  pkgRoot = PACKAGE_ROOT,
  allowGitPull = true,
} = {}) {
  const localInfo = getLocalVersionInfo({ pkgRoot });
  const check = await checkForUpdate({ force: true, fetchImpl, pkgRoot });

  if (localInfo.installMode === 'git' && allowGitPull) {
    try {
      const output = execFileSync('git', ['pull', '--ff-only', 'origin', BRANCH], {
        cwd: pkgRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      const updated = getLocalVersionInfo({ pkgRoot });
      if (updated.sha) saveUpdateState({ installedSha: updated.sha });
      return {
        ok: true,
        mode: 'git',
        message: output || 'Already up to date.',
        localSha: updated.sha,
        localShortSha: updated.shortSha,
        remoteSha: check.remoteSha,
        remoteShortSha: check.remoteShortSha,
        restartRequired: true,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'git',
        message: `git pull failed: ${err.stderr?.toString().trim() || err.message}`,
        remoteShortSha: check.remoteShortSha,
      };
    }
  }

  if (localInfo.installMode === 'global') {
    try {
      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      execFileSync(npmCmd, ['install', '-g', `github:${REPO}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
      });
      if (check.remoteSha) saveUpdateState({ installedSha: check.remoteSha });
      return {
        ok: true,
        mode: 'global',
        remoteSha: check.remoteSha,
        remoteShortSha: check.remoteShortSha,
        message: `Updated global slim-ctx install${check.remoteShortSha ? ` to ${check.remoteShortSha}` : ''}.`,
        restartRequired: true,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'global',
        message: `Global update failed: ${err.stderr?.toString().trim() || err.message}`,
        remoteShortSha: check.remoteShortSha,
      };
    }
  }

  const dirs = findSlimCtxNpxDirs(npxRoot);
  const clearedDirs = [];
  const errors = [];
  for (const dir of dirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
      clearedDirs.push(dir);
    } catch (err) {
      errors.push(`${dir}: ${err.message}`);
    }
  }

  if (check.remoteSha && errors.length === 0) {
    saveUpdateState({ installedSha: check.remoteSha });
  }

  if (clearedDirs.length > 0) {
    return {
      ok: errors.length === 0,
      mode: 'npx',
      clearedDirs,
      errors,
      remoteSha: check.remoteSha,
      remoteShortSha: check.remoteShortSha,
      message:
        errors.length === 0
          ? `Cleared ${clearedDirs.length} cached npx ${clearedDirs.length === 1 ? 'copy' : 'copies'}. Your next \`npx\` run or AI app restart will fetch ${check.remoteShortSha ? `commit ${check.remoteShortSha}` : 'the latest version'}.`
          : `Cleared ${clearedDirs.length} cached ${clearedDirs.length === 1 ? 'copy' : 'copies'}, but some files could not be removed (close running MCP servers and retry).`,
      restartRequired: true,
    };
  }

  return {
    ok: errors.length === 0,
    mode: localInfo.installMode,
    clearedDirs: [],
    errors,
    remoteSha: check.remoteSha,
    remoteShortSha: check.remoteShortSha,
    message:
      errors.length > 0
        ? `Could not clear cached npx copy (it may be locked by a running AI app): ${errors.join('; ')}`
        : check.ok
          ? `No cached npx copy found to clear. Recorded latest commit ${check.remoteShortSha}. Run \`npx -y github:${REPO} --mcp\` or restart your AI app to use the latest version.`
          : check.error || 'Could not reach GitHub to check for updates.',
    restartRequired: false,
  };
}
