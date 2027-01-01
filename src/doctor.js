/**
 * Zero-dependency diagnostic report (`slim-ctx doctor`).
 * Checks:
 *   - Which of the supported AI tools are detected and configured
 *   - Whether the Claude Code auto-wrap hook is enabled
 *   - Whether `slim-ctx` is on PATH (and flags stray quotes in Windows PATH)
 *   - Local stats summary & cached update status
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { getToolTargets, runInstall } from './installer.js';
import { getStatsPath, loadStats } from './stats.js';
import { getCachedUpdateInfo, getLocalVersionInfo } from './updater.js';
import { getLastRunPath } from './expand.js';

function inspectFile(path, { parseJson = false } = {}) {
  try {
    const bytes = statSync(path).size;
    let parseStatus = null;
    if (parseJson) {
      try {
        JSON.parse(readFileSync(path, 'utf8'));
        parseStatus = 'ok';
      } catch {
        parseStatus = 'invalid';
      }
    }
    return { path, exists: true, bytes, ...(parseJson ? { parseStatus } : {}) };
  } catch {
    return { path, exists: false, bytes: 0, ...(parseJson ? { parseStatus: 'missing' } : {}) };
  }
}

function checkPathStatus({ env = process.env, platform = process.platform } = {}) {
  const pathVar = env.PATH || env.Path || '';
  const issues = [];
  if (platform === 'win32' && pathVar.includes('"')) {
    const badEntries = pathVar.split(';').filter((p) => p.includes('"'));
    issues.push(`Stray quote in PATH can break cmd.exe lookups: ${badEntries.join(', ')}`);
  }
  return { issues };
}

export function runDoctor({ envOpts = {} } = {}) {
  const env = envOpts.env || process.env;
  const platform = envOpts.platform || process.platform;
  const local = getLocalVersionInfo();
  const update = getCachedUpdateInfo(local);
  const stats = loadStats();
  const pathStatus = checkPathStatus({ env, platform });
  const statsPath = getStatsPath();
  const statsFile = inspectFile(statsPath, { parseJson: true });
  const lastRun = inspectFile(getLastRunPath());

  const targets = getToolTargets(envOpts);
  const dry = runInstall({ dryRun: true, envOpts });
  const hookTarget = targets.find((t) => t.id === 'claude-hook');
  const hookDry = hookTarget && existsSync(hookTarget.configPath)
    ? runInstall({ targetIds: ['claude-hook'], dryRun: true, envOpts }).results[0]
    : null;

  return {
    version: local.version,
    installMode: local.installMode,
    shortSha: local.shortSha,
    update,
    stats: {
      path: statsPath,
      totalRuns: stats.totalRuns,
      totalSavedTokens: stats.totalSavedTokens,
      parseStatus: statsFile.parseStatus,
    },
    lastRun,
    pathIssues: pathStatus.issues,
    tools: dry.results.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.action === 'unchanged' ? 'configured' : r.action === 'error' ? 'error' : 'detected-not-added',
      path: r.path,
      message: r.message || null,
    })),
    claudeHook: hookDry ? (hookDry.action === 'unchanged' ? 'enabled' : 'not-enabled') : 'not-detected',
  };
}

export function formatDoctorReport(report) {
  const sha = report.shortSha ? ` · ${report.shortSha}` : '';
  const lines = [
    `slim-ctx doctor (v${report.version} · ${report.installMode}${sha})`,
    '',
  ];

  if (report.update.updateAvailable) {
    lines.push(`[update]  Newer commit on GitHub: ${report.update.localShortSha || 'local'} -> ${report.update.remoteShortSha} (run \`slim-ctx update\`)`);
  } else if (report.update.ok) {
    lines.push(`[update]  Up to date (${report.update.remoteShortSha})`);
  } else {
    lines.push('[update]  Not checked yet (run `slim-ctx update --check`)');
  }

  lines.push(
    `[stats]   ${report.stats.totalRuns.toLocaleString()} runs · ${report.stats.totalSavedTokens.toLocaleString()} tokens saved (${report.stats.path})`,
  );
  const statsWarning = report.stats.parseStatus === 'invalid' ? ' [invalid JSON]' : '';
  lines.push(`[last-run] ${report.lastRun.exists ? `${report.lastRun.bytes.toLocaleString()} bytes` : 'not found'} (${report.lastRun.path})`);
  if (statsWarning) lines.push(`[warn]    Stats file contains invalid JSON${statsWarning}`);
  lines.push(`[hook]    Claude Code PreToolUse auto-wrap: ${report.claudeHook}`);

  if (report.pathIssues.length > 0) {
    lines.push('');
    for (const issue of report.pathIssues) {
      lines.push(`[warn]    ${issue}`);
    }
  }

  lines.push('');
  lines.push('Detected AI tools:');
  if (report.tools.length === 0) {
    lines.push('  (none detected automatically — pass --target to install explicitly)');
  } else {
    for (const t of report.tools) {
      const tag = t.status === 'configured' ? '[ok]      ' : t.status === 'error' ? '[error]   ' : '[ready]   ';
      const detail = t.message ? ` (${t.message})` : '';
      lines.push(`  ${tag}${t.name}: ${t.path}${detail}`);
    }
  }

  const ready = report.tools.filter((t) => t.status === 'detected-not-added').map((t) => t.id);
  if (ready.length > 0) {
    lines.push('');
    lines.push(`Tip: add remaining tools with: slim-ctx init --target ${ready.join(',')}`);
  }
  return lines.join('\n');
}
