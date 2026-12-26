/**
 * Zero-dependency local web dashboard for `slim-ctx ui`.
 * Binds strictly to 127.0.0.1, requires a per-session CSRF header on POST routes,
 * and shows real local token savings, format breakdown, recent runs, a live
 * compression playground, and one-click update checking/refreshing.
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { compressOutput } from './compressor.js';
import { getStatsPath, loadStats, resetStats } from './stats.js';
import { checkForUpdate, getCachedUpdateInfo, getLocalVersionInfo, performUpdate } from './updater.js';

function renderHtml(csrfToken) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>slim-ctx — local savings &amp; updates</title>
<style>
  :root {
    --bg: #111113;
    --surface: #18181b;
    --surface-2: #202024;
    --line: #2a2a30;
    --fg: #fafafa;
    --muted: #a1a1aa;
    --dim: #71717a;
    --green: #4ade80;
    --green-fill: #22c55e;
    --green-bg: #12261b;
    --amber: #fbbf24;
    --amber-bg: #271f0e;
    --red: #f87171;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--sans);
    font-size: 14px;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .wrap {
    max-width: 980px;
    margin: 0 auto;
    padding: 28px 20px 56px;
  }
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--line);
    flex-wrap: wrap;
  }
  .brand {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }
  .brand h1 {
    margin: 0;
    font-family: var(--mono);
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--green);
  }
  .brand .meta {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--dim);
  }
  .subtitle {
    margin: 4px 0 0;
    color: var(--muted);
    font-size: 13px;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  button, select {
    font-family: var(--sans);
    font-size: 13px;
    color: var(--fg);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 7px 12px;
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s;
  }
  button:hover:not(:disabled), select:hover { border-color: #52525b; background: #27272c; }
  button:disabled { opacity: 0.55; cursor: not-allowed; }
  button.primary {
    background: var(--green-bg);
    border-color: #166534;
    color: var(--green);
    font-weight: 600;
  }
  button.primary:hover:not(:disabled) {
    background: #173324;
    border-color: var(--green-fill);
  }
  button.danger {
    color: var(--red);
  }
  button.danger:hover:not(:disabled) {
    border-color: #7f1d1d;
    background: #271515;
  }
  .notice {
    margin-top: 16px;
    padding: 12px 14px;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 13px;
  }
  .notice.update-ready {
    border-color: #854d0e;
    background: var(--amber-bg);
  }
  .notice.ok {
    border-color: #166534;
    background: var(--green-bg);
  }
  .notice.err {
    border-color: #7f1d1d;
    background: #261414;
  }
  .notice code {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--fg);
  }
  .kpis {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin-top: 20px;
  }
  .kpi {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 14px 16px;
  }
  .kpi-label {
    font-size: 12px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .kpi-label select {
    padding: 1px 6px;
    font-size: 11px;
    font-family: var(--mono);
  }
  .kpi-val {
    margin-top: 6px;
    font-family: var(--mono);
    font-size: 24px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
  }
  .kpi-val.green { color: var(--green); }
  .kpi-sub {
    margin-top: 4px;
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--dim);
  }
  section {
    margin-top: 20px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--line);
    background: #1c1c20;
    flex-wrap: wrap;
  }
  .sec-head h2 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--fg);
  }
  .sec-head span {
    font-size: 12px;
    color: var(--dim);
    font-family: var(--mono);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th, td {
    padding: 9px 16px;
    text-align: left;
    border-bottom: 1px solid var(--line);
  }
  tr:last-child td { border-bottom: none; }
  th {
    font-size: 11.5px;
    font-weight: 500;
    color: var(--dim);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  td.num, th.num {
    text-align: right;
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
  }
  td.fmt {
    font-family: var(--mono);
    color: var(--fg);
  }
  .bar-cell { width: 32%; }
  .bar-track {
    width: 100%;
    height: 8px;
    background: #27272a;
    border-radius: 3px;
    overflow: hidden;
  }
  .bar-fill {
    height: 100%;
    background: var(--green-fill);
    border-radius: 3px;
  }
  .pct {
    color: var(--green);
    font-weight: 600;
  }
  .empty {
    padding: 24px 16px;
    color: var(--dim);
    font-size: 13px;
  }
  .empty code {
    font-family: var(--mono);
    color: var(--muted);
  }
  .playground {
    padding: 14px 16px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .pg-col label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: var(--muted);
    margin-bottom: 6px;
    font-family: var(--mono);
  }
  textarea, pre.pg-out {
    width: 100%;
    height: 180px;
    margin: 0;
    padding: 10px 12px;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    color: var(--fg);
    font-family: var(--mono);
    font-size: 12px;
    line-height: 1.45;
    resize: vertical;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }
  pre.pg-out {
    border-color: #166534;
    color: #d4d4d8;
  }
  .pg-bar {
    padding: 0 16px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .pg-stats {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--green);
  }
  footer {
    margin-top: 22px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    color: var(--dim);
    flex-wrap: wrap;
  }
  footer code { font-family: var(--mono); color: var(--muted); }
  .confirm-row { display: inline-flex; align-items: center; gap: 6px; }
  [hidden] { display: none !important; }
  @media (max-width: 760px) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .playground { grid-template-columns: 1fr; }
    .bar-cell { display: none; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <div class="brand">
        <h1>slim-ctx</h1>
        <span class="meta" id="verMeta">v1.0.0</span>
      </div>
      <p class="subtitle">Local token savings and updates. Data stays on this machine — no telemetry.</p>
    </div>
    <div class="actions">
      <button id="checkUpdateBtn" type="button">Check for updates</button>
      <button id="updateNowBtn" type="button" class="primary">Update now</button>
    </div>
  </header>

  <div id="updateBanner" class="notice" hidden>
    <div id="updateText"></div>
    <button id="bannerUpdateBtn" type="button" class="primary" hidden>Update now</button>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Tokens saved</div>
      <div class="kpi-val green" id="kpiSaved">0</div>
      <div class="kpi-sub" id="kpiFlow">0 → 0</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Average cut</div>
      <div class="kpi-val" id="kpiPct">0.0%</div>
      <div class="kpi-sub">across all recorded runs</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Commands run</div>
      <div class="kpi-val" id="kpiRuns">0</div>
      <div class="kpi-sub" id="kpiUpdated">not recorded yet</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">
        <span>Est. saved</span>
        <select id="rateSelect" aria-label="Estimated input token rate">
          <option value="1">$1/1M</option>
          <option value="3" selected>$3/1M</option>
          <option value="5">$5/1M</option>
          <option value="15">$15/1M</option>
        </select>
      </div>
      <div class="kpi-val" id="kpiCost">$0.00</div>
      <div class="kpi-sub">rough input-token estimate</div>
    </div>
  </div>

  <section>
    <div class="sec-head">
      <h2>Savings by format</h2>
      <span id="fmtCount">0 formats</span>
    </div>
    <div id="fmtBody"></div>
  </section>

  <section>
    <div class="sec-head">
      <h2>Recent runs</h2>
      <span>last 25 · counts only, no commands saved</span>
    </div>
    <div id="recentBody"></div>
  </section>

  <section>
    <div class="sec-head">
      <h2>Try compression</h2>
      <span>preview only — does not add to saved stats</span>
    </div>
    <div class="playground">
      <div class="pg-col">
        <label for="pgIn"><span>Raw output</span><span id="pgInTok">0 tok</span></label>
        <textarea id="pgIn" placeholder="Paste noisy pytest, cargo test, go test, eslint, git log, or JSON logs here..."></textarea>
      </div>
      <div class="pg-col">
        <label><span>Compressed output</span><span id="pgOutMeta">waiting</span></label>
        <pre class="pg-out" id="pgOut"></pre>
      </div>
    </div>
    <div class="pg-bar">
      <div class="actions">
        <button id="pgRunBtn" type="button" class="primary">Compress preview</button>
        <button id="pgSampleBtn" type="button">Load sample pytest</button>
      </div>
      <div class="pg-stats" id="pgSummary"></div>
    </div>
  </section>

  <footer>
    <span>Stats file: <code id="statsPath">~/.slim-ctx/stats.json</code></span>
    <span class="confirm-row">
      <button id="resetBtn" type="button" class="danger">Reset stats</button>
      <span id="resetConfirm" hidden>
        Are you sure?
        <button id="resetYesBtn" type="button" class="danger">Yes, clear</button>
        <button id="resetNoBtn" type="button">Cancel</button>
      </span>
    </span>
  </footer>
</div>

<script>
const CSRF = ${JSON.stringify(csrfToken)};
let latestStats = null;

function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString();
}

function timeAgo(iso) {
  if (!iso) return 'never';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return sec + 's ago';
  const min = Math.floor(sec / 60);
  if (min < 60) return min + 'm ago';
  const hr = Math.floor(min / 60);
  if (hr < 24) return hr + 'h ago';
  return new Date(iso).toISOString().slice(0, 10);
}

async function api(path, method = 'GET', body = null) {
  const opts = {
    method,
    headers: { 'X-Slim-Ctx-Token': CSRF },
  };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  return res.json();
}

function renderStats(stats) {
  latestStats = stats;
  const saved = Number(stats.totalSavedTokens || 0);
  const raw = Number(stats.totalRawTokens || 0);
  const slim = Number(stats.totalSlimTokens || 0);
  const runs = Number(stats.totalRuns || 0);
  const pct = raw > 0 ? ((saved / raw) * 100).toFixed(1) : '0.0';
  const rate = Number(document.getElementById('rateSelect').value || 3);
  const est = (saved / 1_000_000) * rate;

  document.getElementById('kpiSaved').textContent = fmtNum(saved);
  document.getElementById('kpiFlow').textContent = fmtNum(raw) + ' → ' + fmtNum(slim);
  document.getElementById('kpiPct').textContent = pct + '%';
  document.getElementById('kpiRuns').textContent = fmtNum(runs);
  document.getElementById('kpiUpdated').textContent = stats.updatedAt ? 'last run ' + timeAgo(stats.updatedAt) : 'no runs yet';
  document.getElementById('kpiCost').textContent = est > 0 && est < 0.01 ? '<$0.01' : '$' + est.toFixed(2);

  const entries = Object.entries(stats.byFormat || {}).sort((a, b) => b[1].savedTokens - a[1].savedTokens);
  document.getElementById('fmtCount').textContent = entries.length + (entries.length === 1 ? ' format' : ' formats');
  const fmtBody = document.getElementById('fmtBody');
  if (entries.length === 0) {
    fmtBody.innerHTML = '<div class="empty">No runs recorded yet. Wrap a command with <code>slim-ctx -- npm test</code> or use your MCP server to start tracking.</div>';
  } else {
    const maxSaved = Math.max(1, ...entries.map(([, v]) => v.savedTokens));
    fmtBody.innerHTML =
      '<table><thead><tr><th>Format</th><th class="bar-cell">Share</th><th class="num">Runs</th><th class="num">Raw</th><th class="num">Slim</th><th class="num">Saved</th></tr></thead><tbody>' +
      entries
        .map(([fmt, v]) => {
          const p = v.rawTokens > 0 ? ((v.savedTokens / v.rawTokens) * 100).toFixed(1) : '0.0';
          const w = Math.max(3, Math.round((v.savedTokens / maxSaved) * 100));
          return (
            '<tr><td class="fmt">' + esc(fmt) + '</td>' +
            '<td class="bar-cell"><div class="bar-track"><div class="bar-fill" style="width:' + w + '%"></div></div></td>' +
            '<td class="num">' + fmtNum(v.runs) + '</td>' +
            '<td class="num">' + fmtNum(v.rawTokens) + '</td>' +
            '<td class="num">' + fmtNum(v.slimTokens) + '</td>' +
            '<td class="num pct">-' + p + '%</td></tr>'
          );
        })
        .join('') +
      '</tbody></table>';
  }

  const recent = Array.isArray(stats.recentRuns) ? stats.recentRuns : [];
  const recentBody = document.getElementById('recentBody');
  if (recent.length === 0) {
    recentBody.innerHTML = '<div class="empty">Recent runs will appear here after your next command.</div>';
  } else {
    recentBody.innerHTML =
      '<table><thead><tr><th>When</th><th>Format</th><th class="num">Raw</th><th class="num">Slim</th><th class="num">Cut</th></tr></thead><tbody>' +
      recent
        .map(
          (r) =>
            '<tr><td>' + esc(timeAgo(r.ts)) + '</td>' +
            '<td class="fmt">' + esc(r.format) + '</td>' +
            '<td class="num">' + fmtNum(r.rawTokens) + '</td>' +
            '<td class="num">' + fmtNum(r.slimTokens) + '</td>' +
            '<td class="num pct">-' + Number(r.savedPct || 0).toFixed(1) + '%</td></tr>',
        )
        .join('') +
      '</tbody></table>';
  }
}

function showBanner(kind, html, showBtn = false) {
  const b = document.getElementById('updateBanner');
  b.className = 'notice' + (kind ? ' ' + kind : '');
  document.getElementById('updateText').innerHTML = html;
  document.getElementById('bannerUpdateBtn').hidden = !showBtn;
  b.hidden = false;
}

function renderUpdate(u) {
  const sha = u.localShortSha ? ' · ' + u.localShortSha : '';
  document.getElementById('verMeta').textContent = 'v' + (u.localVersion || '1.0.0') + ' (' + (u.installMode || 'local') + sha + ')';
  if (u.updateAvailable) {
    showBanner(
      'update-ready',
      'Update available on GitHub: <code>' + esc(u.localShortSha || 'local') + '</code> → <code>' + esc(u.remoteShortSha) + '</code>' +
        (u.remoteMessage ? ' — ' + esc(u.remoteMessage) : ''),
      true,
    );
  } else if (u.ok && u.remoteShortSha) {
    showBanner(
      'ok',
      'Up to date with GitHub <code>main</code> (<code>' + esc(u.remoteShortSha) + '</code>)' +
        (u.checkedAt ? ' · checked ' + esc(timeAgo(u.checkedAt)) : ''),
      false,
    );
  } else if (u.error) {
    showBanner('err', 'Update check failed: ' + esc(u.error), false);
  }
}

async function refreshState() {
  const data = await api('/api/state');
  document.getElementById('statsPath').textContent = data.statsPath || '~/.slim-ctx/stats.json';
  renderStats(data.stats);
  if (data.update && (data.update.ok || data.update.updateAvailable)) {
    renderUpdate(data.update);
  } else if (data.version) {
    const sha = data.version.shortSha ? ' · ' + data.version.shortSha : '';
    document.getElementById('verMeta').textContent = 'v' + data.version.version + ' (' + data.version.installMode + sha + ')';
  }
}

async function runCheck() {
  const btn = document.getElementById('checkUpdateBtn');
  btn.disabled = true;
  btn.textContent = 'Checking...';
  try {
    const u = await api('/api/update/check', 'POST');
    renderUpdate(u);
  } catch (err) {
    showBanner('err', 'Update check error: ' + esc(err.message), false);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Check for updates';
  }
}

async function runUpdate() {
  const b1 = document.getElementById('updateNowBtn');
  const b2 = document.getElementById('bannerUpdateBtn');
  b1.disabled = true;
  b2.disabled = true;
  b1.textContent = 'Updating...';
  try {
    const res = await api('/api/update', 'POST');
    showBanner(res.ok ? 'ok' : 'err', esc(res.message || 'Done.'), false);
    if (res.localShortSha) {
      await refreshState();
    }
  } catch (err) {
    showBanner('err', 'Update error: ' + esc(err.message), false);
  } finally {
    b1.disabled = false;
    b2.disabled = false;
    b1.textContent = 'Update now';
  }
}

async function runPlayground() {
  const text = document.getElementById('pgIn').value;
  if (!text.trim()) return;
  const res = await api('/api/compress', 'POST', { text });
  document.getElementById('pgInTok').textContent = fmtNum(res.stats.rawTokens) + ' tok';
  document.getElementById('pgOutMeta').textContent = res.format + ' · ' + fmtNum(res.stats.slimTokens) + ' tok';
  document.getElementById('pgOut').textContent = res.output;
  document.getElementById('pgSummary').textContent =
    fmtNum(res.stats.rawTokens) + ' → ' + fmtNum(res.stats.slimTokens) + ' tok (-' + res.stats.savedPct.toFixed(1) + '%) · ' +
    res.stats.rawLines + ' → ' + res.stats.slimLines + ' lines';
}

document.getElementById('checkUpdateBtn').addEventListener('click', runCheck);
document.getElementById('updateNowBtn').addEventListener('click', runUpdate);
document.getElementById('bannerUpdateBtn').addEventListener('click', runUpdate);
document.getElementById('rateSelect').addEventListener('change', () => {
  if (latestStats) renderStats(latestStats);
});
document.getElementById('pgRunBtn').addEventListener('click', runPlayground);
document.getElementById('pgSampleBtn').addEventListener('click', () => {
  const passed = Array.from({ length: 40 }, (_, i) => 'tests/test_api.py::test_case_' + i + ' PASSED [ ' + Math.round(((i + 1) / 41) * 100) + '%]');
  document.getElementById('pgIn').value = [
    '============================= test session starts =============================',
    'collected 41 items',
    ...passed,
    'tests/auth/test_token.py::test_expired_rejected FAILED [100%]',
    '================================== FAILURES ===================================',
    'tests/auth/test_token.py:84: AssertionError: assert 200 == 401',
    '======================== 1 failed, 40 passed in 1.92s =========================',
  ].join('\\n');
  runPlayground();
});

document.getElementById('resetBtn').addEventListener('click', () => {
  document.getElementById('resetConfirm').hidden = false;
  document.getElementById('resetBtn').hidden = true;
});
document.getElementById('resetNoBtn').addEventListener('click', () => {
  document.getElementById('resetConfirm').hidden = true;
  document.getElementById('resetBtn').hidden = false;
});
document.getElementById('resetYesBtn').addEventListener('click', async () => {
  await api('/api/reset', 'POST');
  document.getElementById('resetConfirm').hidden = true;
  document.getElementById('resetBtn').hidden = false;
  refreshState();
});

refreshState();
</script>
</body>
</html>`;
}

function readJsonBody(req, limitBytes = 2_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

export function createDashboardServer({
  updateChecker = checkForUpdate,
  updater = performUpdate,
} = {}) {
  const csrfToken = randomBytes(16).toString('hex');
  const html = renderHtml(csrfToken);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const path = url.pathname;

    if (req.method === 'GET' && path === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
      });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && path === '/api/state') {
      const version = getLocalVersionInfo();
      return sendJson(res, 200, {
        stats: loadStats(),
        statsPath: getStatsPath(),
        version,
        update: getCachedUpdateInfo(version),
      });
    }

    if (req.method === 'POST' && path.startsWith('/api/')) {
      const provided = req.headers['x-slim-ctx-token'];
      if (provided !== csrfToken) {
        return sendJson(res, 403, { ok: false, error: 'Missing or invalid session token.' });
      }
    }

    if (req.method === 'POST' && path === '/api/update/check') {
      const info = await updateChecker({ force: true });
      return sendJson(res, 200, info);
    }

    if (req.method === 'POST' && path === '/api/update') {
      const result = await updater();
      return sendJson(res, result.ok ? 200 : 500, result);
    }

    if (req.method === 'POST' && path === '/api/reset') {
      resetStats();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && path === '/api/compress') {
      try {
        const body = await readJsonBody(req);
        const compressed = compressOutput(String(body.text ?? ''), { format: body.format || 'auto' });
        return sendJson(res, 200, compressed);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  });

  return { server, csrfToken };
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // User can open printed URL manually
  }
}

export async function startDashboard({ port = 4173, open = true } = {}) {
  const { server } = createDashboardServer();

  const actualPort = await new Promise((resolve, reject) => {
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && port !== 0) {
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
      } else {
        reject(err);
      }
    });
    server.listen(port, '127.0.0.1', () => resolve(server.address().port));
  });

  const url = `http://127.0.0.1:${actualPort}`;
  console.log(`slim-ctx dashboard running at ${url}`);
  console.log('Press Ctrl+C to stop.');
  if (open) openBrowser(url);
  return { server, url, port: actualPort };
}
