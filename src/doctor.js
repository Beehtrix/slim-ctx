/**
 * Zero-dependency diagnostic report (`slim-ctx doctor`).
 * Checks:
 *   - Which of the supported AI tools are detected and configured
 *   - Whether the Claude Code auto-wrap hook is enabled
 *   - Whether `slim-ctx` is on PATH (and flags stray quotes in Windows PATH)
 *   - Local stats summary & cached update status
 */

import { existsSync } from 'node:fs';
import { getToolTargets, runInstall } from './installer.js';
import { getStatsPath, loadStats } from './stats.js';
import { getCachedUpdateInfo, getLocalVersionInfo } from './updater.js';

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
      path: getStatsPath(),
      totalRuns: stats.totalRuns,
      totalSavedTokens: stats.totalSavedTokens,
    },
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
