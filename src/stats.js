/**
 * Local lifetime and daily token-savings tracker.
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
    schemaVersion: 1,
    daily: {},
    totalRuns: 0,
    totalRawTokens: 0,
    totalSlimTokens: 0,
    totalSavedTokens: 0,
    byFormat: {},
    recentRuns: [],
    updatedAt: null,
  };
}

export function loadStats(since) {
  const statsPath = getStatsPath();
  try {
    const raw = readFileSync(statsPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyStats();
    const stats = {
      version: 1,
      schemaVersion: 1,
      daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
      totalRuns: Number(parsed.totalRuns) || 0,
      totalRawTokens: Number(parsed.totalRawTokens) || 0,
      totalSlimTokens: Number(parsed.totalSlimTokens) || 0,
      totalSavedTokens: Number(parsed.totalSavedTokens) || 0,
      byFormat: parsed.byFormat && typeof parsed.byFormat === 'object' ? parsed.byFormat : {},
      recentRuns: Array.isArray(parsed.recentRuns) ? parsed.recentRuns.slice(0, MAX_RECENT_RUNS) : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
    if (since === undefined) return stats;

    const window = emptyStats();
    const today = new Date();
    const end = today.toISOString().slice(0, 10);
    const startMs = Date.parse(end) - (since - 1) * 86400000;
    const start = new Date(Math.max(0, startMs)).toISOString().slice(0, 10);
    for (const [date, day] of Object.entries(stats.daily)) {
      if (date < start || date > end) continue;
      window.daily[date] = day;
      window.totalRuns += day.runs;
      window.totalRawTokens += day.rawTokens;
      window.totalSlimTokens += day.compressedTokens;
      window.totalSavedTokens += day.savedTokens;
      for (const [fmt, counts] of Object.entries(day.byFormat)) {
        addFormat(window.byFormat, fmt, counts);
      }
    }
    window.recentRuns = stats.recentRuns.filter(({ ts }) => ts >= start && ts.slice(0, 10) <= end);
    window.updatedAt = window.recentRuns[0]?.ts ?? null;
    return window;
  } catch {
    return emptyStats();
  }
}

function addFormat(formats, fmt, counts) {
  const prev = formats[fmt] ?? { runs: 0, rawTokens: 0, slimTokens: 0, savedTokens: 0 };
  formats[fmt] = {
    runs: prev.runs + counts.runs,
    rawTokens: prev.rawTokens + counts.rawTokens,
    slimTokens: prev.slimTokens + counts.slimTokens,
    savedTokens: prev.savedTokens + counts.savedTokens,
  };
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

    const day = stats.daily[now.slice(0, 10)] ??= {
      runs: 0, rawTokens: 0, compressedTokens: 0, savedTokens: 0, byFormat: {},
    };
    day.runs += 1;
    day.rawTokens += rawTokens;
    day.compressedTokens += slimTokens;
    day.savedTokens += savedTokens;
    const counts = { runs: 1, rawTokens, slimTokens, savedTokens };
    addFormat(stats.byFormat, fmt, counts);
    addFormat(day.byFormat, fmt, counts);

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

export function filterStatsByFormat(stats, format) {
  if (!format || format === 'auto') return stats;
  const selected = stats.byFormat?.[format];
  const filtered = {
    ...stats,
    totalRuns: selected?.runs ?? 0,
    totalRawTokens: selected?.rawTokens ?? 0,
    totalSlimTokens: selected?.slimTokens ?? 0,
    totalSavedTokens: selected?.savedTokens ?? 0,
    byFormat: selected ? { [format]: selected } : {},
    daily: {},
    recentRuns: (stats.recentRuns || []).filter((run) => run.format === format),
  };
  for (const [date, day] of Object.entries(stats.daily || {})) {
    const counts = day.byFormat?.[format];
    if (!counts) continue;
    filtered.daily[date] = {
      runs: counts.runs,
      rawTokens: counts.rawTokens,
      compressedTokens: counts.slimTokens,
      savedTokens: counts.savedTokens,
      byFormat: { [format]: counts },
    };
  }
  return filtered;
}

function csvField(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function formatStatsCsv(stats) {
  const lines = ['date,runs,rawTokens,compressedTokens,savedTokens'];
  for (const date of Object.keys(stats?.daily || {}).sort()) {
    const day = stats.daily[date];
    lines.push([
      date,
      day.runs,
      day.rawTokens,
      day.compressedTokens,
      day.savedTokens,
    ].map(csvField).join(','));
  }
  return lines.join('\n');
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
