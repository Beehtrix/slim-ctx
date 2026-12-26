/**
 * Privacy-safe local lifetime token-savings tracker.
 * Stores only aggregate token counts per output format — never commands, paths, or output text.
 */

import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function getStatsPath() {
  return process.env.SLIM_CTX_STATS_PATH || join(homedir(), '.slim-ctx', 'stats.json');
}

const MAX_RECENT_RUNS = 25;

function emptyStats() {
  return {
    version: 1,
    totalRuns: 0,
    totalRawTokens: 0,
    totalSlimTokens: 0,
    totalSavedTokens: 0,
    byFormat: {},
    recentRuns: [],
    updatedAt: null,
  };
}

export function loadStats() {
  const statsPath = getStatsPath();
  try {
    const raw = readFileSync(statsPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyStats();
    return {
      version: 1,
      totalRuns: Number(parsed.totalRuns) || 0,
      totalRawTokens: Number(parsed.totalRawTokens) || 0,
      totalSlimTokens: Number(parsed.totalSlimTokens) || 0,
      totalSavedTokens: Number(parsed.totalSavedTokens) || 0,
      byFormat: parsed.byFormat && typeof parsed.byFormat === 'object' ? parsed.byFormat : {},
      recentRuns: Array.isArray(parsed.recentRuns) ? parsed.recentRuns.slice(0, MAX_RECENT_RUNS) : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return emptyStats();
  }
}

export function recordRun(result) {
  if (!result || !result.stats) return false;
  const statsPath = getStatsPath();
  try {
    const stats = loadStats();
    const fmt = String(result.format || 'generic');
    const rawTokens = Math.max(0, Number(result.stats.rawTokens) || 0);
    const slimTokens = Math.max(0, Number(result.stats.slimTokens) || 0);
    const savedTokens = Math.max(0, rawTokens - slimTokens);
    const savedPct = rawTokens > 0 ? Number(((savedTokens / rawTokens) * 100).toFixed(1)) : 0;
    const now = new Date().toISOString();

    stats.totalRuns += 1;
    stats.totalRawTokens += rawTokens;
    stats.totalSlimTokens += slimTokens;
    stats.totalSavedTokens += savedTokens;
    stats.updatedAt = now;

    const prev = stats.byFormat[fmt] || { runs: 0, rawTokens: 0, slimTokens: 0, savedTokens: 0 };
    stats.byFormat[fmt] = {
      runs: prev.runs + 1,
      rawTokens: prev.rawTokens + rawTokens,
      slimTokens: prev.slimTokens + slimTokens,
      savedTokens: prev.savedTokens + savedTokens,
    };

    stats.recentRuns.unshift({ ts: now, format: fmt, rawTokens, slimTokens, savedTokens, savedPct });
    if (stats.recentRuns.length > MAX_RECENT_RUNS) {
      stats.recentRuns.length = MAX_RECENT_RUNS;
    }

    mkdirSync(dirname(statsPath), { recursive: true });
    writeFileSync(statsPath, JSON.stringify(stats, null, 2), 'utf8');
    return true;
  } catch {
    // Read-only or restricted environment: never fail a command over stats.
    return false;
  }
}

export function resetStats() {
  const statsPath = getStatsPath();
  try {
    unlinkSync(statsPath);
    return true;
  } catch {
    return false;
  }
}

function makeBar(ratio, width = 14) {
  const filled = Math.max(0, Math.min(width, Math.round(ratio * width)));
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)}`;
}

export function formatStatsReport(stats) {
  if (!stats || stats.totalRuns === 0) {
    return 'No slim-ctx runs recorded yet. Run a command with `slim-ctx -- <cmd>` to start tracking local token savings.';
  }
  const avgPct =
    stats.totalRawTokens > 0
      ? ((stats.totalSavedTokens / stats.totalRawTokens) * 100).toFixed(1)
      : '0.0';
  const estSaved = (stats.totalSavedTokens / 1_000_000) * 3;
  const estLabel = estSaved > 0 && estSaved < 0.01 ? '<$0.01' : `$${estSaved.toFixed(2)}`;

  const lines = [
    `slim-ctx local stats (${stats.totalRuns.toLocaleString()} ${stats.totalRuns === 1 ? 'run' : 'runs'})`,
    `Tokens: ${stats.totalRawTokens.toLocaleString()} -> ${stats.totalSlimTokens.toLocaleString()} (${stats.totalSavedTokens.toLocaleString()} saved, -${avgPct}%, est. ${estLabel} @ $3/1M)`,
    `File:   ${getStatsPath()}`,
    '',
    'Format      Share           Runs      Raw tok     Slim tok      Saved',
    '----------  --------------  ----  -----------  -----------  ---------',
  ];

  const entries = Object.entries(stats.byFormat).sort((a, b) => b[1].savedTokens - a[1].savedTokens);
  const maxSaved = Math.max(1, ...entries.map(([, s]) => s.savedTokens));
  for (const [fmt, s] of entries) {
    const pct = s.rawTokens > 0 ? ((s.savedTokens / s.rawTokens) * 100).toFixed(1) : '0.0';
    const bar = makeBar(s.savedTokens / maxSaved, 14);
    lines.push(
      `${fmt.padEnd(10)}  ${bar}  ${String(s.runs).padStart(4)}  ${s.rawTokens.toLocaleString().padStart(11)}  ${s.slimTokens.toLocaleString().padStart(11)}  ${`-${pct}%`.padStart(9)}`,
    );
  }
  return lines.join('\n');
}
