/**
 * Generates reproducible benchmark metrics from real compressor runs on
 * realistic test/build/git/log outputs, and writes assets/side-by-side.svg.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compressOutput } from '../src/compressor.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function buildFixtures() {
  // 1. pytest verbose output with 120 passing tests and 1 real failure
  const pytestPassed = Array.from({ length: 120 }, (_, i) =>
    `tests/api/test_handler_${String(i % 8)}.py::TestSuite::test_case_${i} PASSED [ ${String(Math.round(((i + 1) / 121) * 100)).padStart(3)}%]`,
  );
  const pytest = [
    '============================= test session starts =============================',
    'platform linux -- Python 3.12.8, pytest-8.3.4, pluggy-1.5.0',
    'rootdir: /workspace/api-service',
    'collected 121 items',
    '',
    ...pytestPassed.slice(0, 62),
    'tests/auth/test_token.py::TestRefresh::test_expired_refresh_rejected FAILED [ 52%]',
    ...pytestPassed.slice(62),
    '',
    '================================== FAILURES ===================================',
    '______________ TestRefresh.test_expired_refresh_rejected ______________________',
    'tests/auth/test_token.py:84: in test_expired_refresh_rejected',
    '    assert resp.status_code == 401',
    'E   AssertionError: assert 200 == 401',
    '=========================== short test summary info ===========================',
    'FAILED tests/auth/test_token.py::TestRefresh::test_expired_refresh_rejected - AssertionError: assert 200 == 401',
    '======================== 1 failed, 120 passed in 4.18s ========================',
  ].join('\n');

  // 2. cargo test output with compiling spam + 140 passing tests + 1 panic
  const cargoBuild = Array.from({ length: 55 }, (_, i) => `   Compiling crate_dep_${i} v0.${(i % 9) + 1}.0`);
  const cargoOk = Array.from({ length: 140 }, (_, i) => `test parser::tests::case_${i} ... ok`);
  const cargoTest = [
    ...cargoBuild,
    '    Finished `test` profile [unoptimized + debuginfo] target(s) in 11.42s',
    '     Running unittests src/lib.rs (target/debug/deps/app-9fa12c)',
    '',
    'running 141 tests',
    ...cargoOk.slice(0, 70),
    'test colors::tests::decode_del_escape ... FAILED',
    ...cargoOk.slice(70),
    '',
    'failures:',
    '',
    '---- colors::tests::decode_del_escape stdout ----',
    "thread 'colors::tests::decode_del_escape' panicked at src/colors.rs:142:9:",
    'assertion `left == right` failed',
    '  left: None',
    ' right: Some("\\x7f")',
    '',
    'test result: FAILED. 140 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.42s',
  ].join('\n');

  // 3. Vitest / JS test run with 80 passing tests and 1 failure
  const jsPass = Array.from({ length: 80 }, (_, i) => ` ✓ tests/components/row_${i % 6}.test.js (${(i % 9) + 1}ms) test case ${i}`);
  const jsTest = [
    ' RUN  v3.1.2 /workspace/web',
    '',
    ...jsPass,
    ' × tests/auth/session.test.js > keeps redirect query on login (4ms)',
    '   AssertionError: expected "/login" to contain "next=/settings"',
    ' ❯ tests/auth/session.test.js:48:21',
    '',
    ' Test Files  1 failed | 11 passed (12)',
    '      Tests  1 failed | 80 passed (81)',
    '   Duration  2.84s',
  ].join('\n');

  // 4. git log -n 30
  const gitLog = Array.from({ length: 30 }, (_, i) => {
    const hash = `${(0x1000000 + i * 2654435).toString(16).padStart(7, '0')}`.repeat(6).slice(0, 40);
    return [
      `commit ${hash}`,
      `Author: Dev ${i % 5} <dev${i % 5}@example.org>`,
      `Date:   Fri Dec ${String((i % 25) + 1).padStart(2, '0')} 12:00:00 2026 -0800`,
      '',
      `    fix(core): handle edge case #${200 + i}`,
      '',
      `    Extra body context explaining why case ${i} needed guarding against null values.`,
      '',
    ].join('\n');
  }).join('\n');

  // 5. git diff with wide unchanged context
  const diffLines = [
    'diff --git a/src/server.js b/src/server.js',
    'index 1122334..5566778 100644',
    '--- a/src/server.js',
    '+++ b/src/server.js',
    '@@ -10,60 +10,61 @@ export function startServer(config) {',
    ...Array.from({ length: 28 }, (_, i) => `  const line_${i} = readConfig(${i});`),
    '- const timeout = 5000;',
    '+ const timeout = config.timeoutMs ?? 10000;',
    '+ if (timeout <= 0) throw new Error("timeout must be positive");',
    ...Array.from({ length: 28 }, (_, i) => `  registerRoute("/api/v1/r${i}", handlers[${i}]);`),
  ].join('\n');

  // 6. NDJSON server logs (180 repetitive info lines + 2 real errors)
  const jsonLogs = [
    ...Array.from({ length: 90 }, () => JSON.stringify({ level: 'info', msg: 'healthcheck ok', status: 200, ms: 2 })),
    JSON.stringify({ level: 'error', msg: 'database pool exhausted', err: 'timeout after 5000ms' }),
    ...Array.from({ length: 90 }, () => JSON.stringify({ level: 'info', msg: 'healthcheck ok', status: 200, ms: 3 })),
    JSON.stringify({ level: 'warn', msg: 'retrying upstream webhook', attempt: 2 }),
  ].join('\n');

  return [
    { name: 'pytest (120 pass, 1 fail)', raw: pytest },
    { name: 'cargo test (55 build, 140 pass, 1 fail)', raw: cargoTest },
    { name: 'vitest (80 pass, 1 fail)', raw: jsTest },
    { name: 'git log (30 commits)', raw: gitLog },
    { name: 'git diff (1 hunk, wide context)', raw: diffLines },
    { name: 'NDJSON logs (180 info, 1 warn, 1 err)', raw: jsonLogs },
  ];
}

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function truncate(str, max) {
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

function renderSideBySideSvg(pytestResult, rawPytest, allResults) {
  const rawPreviewLines = [
    '=== test session starts ===',
    'platform linux -- Python 3.12.8',
    'rootdir: /workspace/api-service',
    'collected 121 items',
    '',
    'test_handler_0.py::test_case_0 PASSED [  1%]',
    'test_handler_1.py::test_case_1 PASSED [  2%]',
    'test_handler_2.py::test_case_2 PASSED [  3%]',
    'test_handler_3.py::test_case_3 PASSED [  4%]',
    'test_handler_4.py::test_case_4 PASSED [  5%]',
    '... (115 more PASSED lines dumped) ...',
    'test_handler_7.py::test_case_119 PASSED [100%]',
    '',
    '=== FAILURES ===',
    'tests/auth/test_token.py:84:',
    'AssertionError: assert 200 == 401',
    '=== 1 failed, 120 passed in 4.18s ===',
  ];

  const slimLines = pytestResult.output.split('\n').slice(0, 17).map((l) => truncate(l, 56));
  const ps = pytestResult.stats;

  // Real benchmark bars inside the footer section
  const barRows = allResults.map((r, idx) => {
    const y = 502 + idx * 30;
    const rawW = 350;
    const slimW = Math.max(4, Math.round((r.stats.slimTokens / r.stats.rawTokens) * rawW));
    const pctLabel = `-${r.stats.savedPct.toFixed(1)}%`;
    return `
    <text x="48" y="${y}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" fill="#141413">${escapeXml(r.name)}</text>
    <rect x="330" y="${y - 10}" width="${rawW}" height="10" rx="2" fill="#e7e7e1"/>
    <rect x="330" y="${y - 10}" width="${slimW}" height="10" rx="2" fill="#1c6b48"/>
    <text x="698" y="${y}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" fill="#52524d">${r.stats.rawTokens.toLocaleString()} → ${r.stats.slimTokens.toLocaleString()} tok</text>
    <text x="952" y="${y}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="#1c6b48" text-anchor="end">${pctLabel}</text>`;
  }).join('');

  const leftText = rawPreviewLines
    .map((line, i) => {
      const color = /PASSED/.test(line)
        ? '#7b7b73'
        : /FAIL|AssertionError/.test(line)
          ? '#8f2d2d'
          : '#32322e';
      return `<text x="64" y="${158 + i * 16}" xml:space="preserve" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.8" fill="${color}">${escapeXml(truncate(line, 52))}</text>`;
    })
    .join('\n    ');

  const rightText = slimLines
    .map((line, i) => {
      const color = /^\.\.\./.test(line)
        ? '#1c6b48'
        : /FAIL|AssertionError|test_token\.py/.test(line)
          ? '#8f2d2d'
          : '#141413';
      return `<text x="526" y="${158 + i * 16}" xml:space="preserve" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.8" fill="${color}">${escapeXml(line)}</text>`;
    })
    .join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="698" viewBox="0 0 1000 698" role="img" aria-label="Side-by-side comparison of raw pytest output versus slim-ctx compressed output">
  <rect width="1000" height="698" fill="#f6f6f3"/>
  <rect x="20" y="20" width="960" height="658" rx="10" fill="#ffffff" stroke="#deded7" stroke-width="1"/>

  <!-- Header -->
  <text x="48" y="60" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" font-weight="600" fill="#141413">slim-ctx</text>
  <text x="122" y="60" font-family="ui-sans-serif, system-ui, sans-serif" font-size="14" fill="#686860">Same command. Every failure kept. Noise removed.</text>
  <text x="952" y="60" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" fill="#1c6b48" text-anchor="end">pytest: -${ps.savedPct.toFixed(1)}% tokens</text>
  <line x1="48" y1="78" x2="952" y2="78" stroke="#e7e7e1" stroke-width="1"/>

  <!-- Left panel: Raw -->
  <rect x="48" y="98" width="438" height="338" rx="7" fill="#fafaf8" stroke="#e2e2db" stroke-width="1"/>
  <rect x="48" y="98" width="438" height="34" rx="7" fill="#f0f0eb"/>
  <rect x="48" y="122" width="438" height="10" fill="#f0f0eb"/>
  <line x1="48" y1="132" x2="486" y2="132" stroke="#e2e2db" stroke-width="1"/>
  <text x="64" y="120" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="600" fill="#52524d">$ pytest -v</text>
  <text x="470" y="120" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#8f2d2d" text-anchor="end">${ps.rawTokens.toLocaleString()} tok · ${ps.rawLines} lines</text>
  ${leftText}

  <!-- Right panel: Compressed -->
  <rect x="510" y="98" width="442" height="338" rx="7" fill="#ffffff" stroke="#1c6b48" stroke-width="1.25"/>
  <rect x="510" y="98" width="442" height="34" rx="7" fill="#eef5f1"/>
  <rect x="510" y="122" width="442" height="10" fill="#eef5f1"/>
  <line x1="510" y1="132" x2="952" y2="132" stroke="#cfe2d8" stroke-width="1"/>
  <text x="526" y="120" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="600" fill="#1c6b48">$ slim-ctx -- pytest -v</text>
  <text x="936" y="120" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="600" fill="#1c6b48" text-anchor="end">${ps.slimTokens.toLocaleString()} tok · ${ps.slimLines} lines</text>
  ${rightText}

  <!-- Bottom measured benchmark bars -->
  <line x1="48" y1="458" x2="952" y2="458" stroke="#e7e7e1" stroke-width="1"/>
  <text x="48" y="480" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" font-weight="600" fill="#141413">Measured token reduction across formats</text>
  <text x="952" y="480" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" fill="#75756e" text-anchor="end">green bar = tokens sent to agent</text>
  ${barRows}
</svg>
`;
}

export function runBenchmarks() {
  const fixtures = buildFixtures();
  return fixtures.map((f) => {
    const result = compressOutput(f.raw);
    return { name: f.name, raw: f.raw, ...result };
  });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('benchmark.mjs')) {
  const results = runBenchmarks();
  const checkOnly = process.argv.includes('--check');

  console.log('| Output | Raw tokens | slim-ctx tokens | Saved | Lines |');
  console.log('| :--- | ---: | ---: | ---: | :--- |');
  for (const r of results) {
    console.log(
      `| ${r.name} | ${r.stats.rawTokens.toLocaleString()} | ${r.stats.slimTokens.toLocaleString()} | **-${r.stats.savedPct}%** | ${r.stats.rawLines} -> ${r.stats.slimLines} |`,
    );
  }

  if (!checkOnly) {
    const outPath = resolve(ROOT, 'assets/side-by-side.svg');
    mkdirSync(dirname(outPath), { recursive: true });
    const svg = renderSideBySideSvg(results[0], results[0].raw, results);
    writeFileSync(outPath, svg, 'utf8');
    console.log(`\nWrote ${outPath}`);
  }
}
