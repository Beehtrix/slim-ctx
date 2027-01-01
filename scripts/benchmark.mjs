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
  // dbt run with many passing models and one failure.
  const dbtLog = [
    '12:00:01  Running with dbt=1.7.4',
    '12:00:02  Found 60 models, 0 tests, 0 snapshots',
    ...Array.from({ length: 59 }, (_, i) => [
      `12:00:03  ${i + 1} of 60 START sql table model analytics.model_${i} ........ [RUN]`,
      `12:00:04  ${i + 1} of 60 OK created sql table model analytics.model_${i} ... [SELECT 100 in 1.2s]`,
    ]).flat(),
    '12:00:09  60 of 60 ERROR creating sql table model analytics.broken ...... [ERROR in 0.5s]',
    '12:00:09  Completed with 1 error and 0 warnings:',
    '12:00:09  Database Error in model broken (models/broken.sql)',
    '12:00:09    column "a" does not exist',
    '12:00:09    compiled code at target/run/proj/models/broken.sql',
    '12:00:09  Done. PASS=59 WARN=0 ERROR=1 SKIP=0 TOTAL=60',
  ].join('\n');

  const pythonTraceback = [
    'Traceback (most recent call last):',
    '  File "/app/main.py", line 8, in serve',
    '    return await app(scope, receive, send)',
    ...Array.from({ length: 64 }, (_, i) => [
      `  File "/venv/lib/python3.12/site-packages/web/layer_${i}.py", line ${i + 10}, in dispatch`,
      '    response = await self.app(scope, receive, send)',
    ]).flat(),
    '  File "/app/routes.py", line 27, in get_item',
    '    return items[key]',
    '           ~~~~~^^^^^',
    "KeyError: 'missing'",
    'Process exited with code 1',
  ].join('\n');

  // Terraform plan with refresh and data-read chatter before a replacement.
  const terraformPlan = [
    ...Array.from({ length: 40 }, (_, i) => `module.compute.aws_instance.node[${i}]: Refreshing state... [id=i-fixture${i}]`),
    'data.aws_ami.latest: Reading...',
    'data.aws_ami.latest: Read complete after 1s [id=ami-new]',
    'Terraform used the selected providers to generate the following execution plan.',
    'Resource actions are indicated with the following symbols:',
    '-/+ destroy and then create replacement',
    '  # aws_instance.worker must be replaced',
    '-/+ resource "aws_instance" "worker" {',
    '      ~ ami = "ami-old" -> "ami-new" # forces replacement',
    '    }',
    '  # aws_instance.web will be updated in-place',
    '  ~ resource "aws_instance" "web" {',
    '        id = "i-fixture"',
    '        monitoring = false',
    '        hibernation = false',
    '        ebs_optimized = true',
    '      ~ instance_type = "t3.micro" -> "t3.small"',
    '    }',
    'Plan: 1 to add, 1 to change, 1 to destroy.',
    '╷',
    '│ Warning: Deprecated attribute',
    '│   on main.tf line 12, in resource "aws_instance" "web":',
    '│ Please update the configuration.',
    '╵',
  ].join('\n');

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

  // 7. go test -v output with 90 passing tests and 1 failure
  const goPassed = Array.from({ length: 90 }, (_, i) => [
    `=== RUN   TestServiceHandler_${i}`,
    `--- PASS: TestServiceHandler_${i} (0.00s)`,
  ]).flat();
  const goTest = [
    ...goPassed.slice(0, 88),
    '=== RUN   TestTokenRefreshExpired',
    '    token_test.go:64: expected status 401, got 200',
    '--- FAIL: TestTokenRefreshExpired (0.01s)',
    ...goPassed.slice(88),
    'FAIL',
    'FAIL\tgithub.com/example/api/auth\t0.142s',
  ].join('\n');

  // 8. ESLint / lint output with many clean checked files and 2 real errors
  const cleanFiles = Array.from({ length: 45 }, (_, i) => `Checking src/components/panel_${i}.ts`);
  const lintOut = [
    ...cleanFiles,
    'src/api/client.ts',
    '  42:13  error    Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any',
    '  87:5   warning  Unused variable "legacyToken"              @typescript-eslint/no-unused-vars',
    '',
    '✖ 2 problems (1 error, 1 warning)',
  ].join('\n');

  // 9. Unity Editor.log / C# build spam
  const unityLog = [
    'Mono path[0] = "C:/Unity/Editor/Data/Managed"',
    'Initialize engine version: 6000.0.1f1',
    ...Array.from({ length: 60 }, (_, i) => `Start importing Assets/Textures/tile_${i}.png using Guid(a1b2c3${i})`),
    'Assets/Scripts/Player.cs(42,13): error CS0103: The name "jumpForce" does not exist in the current context',
    'NullReferenceException: Object reference not set to an instance of an object',
    '(Filename: Assets/Scripts/Player.cs Line: 55)',
    'Build FAILED.',
  ].join('\n');

  // 10. Playwright accessibility snapshot with empty generic wrapper divs
  const snapLog = [
    '- document [ref=e1]:',
    ...Array.from({ length: 45 }, (_, i) => `  - generic [ref=e${i + 2}]:`),
    '  - navigation [ref=e60]:',
    '    - link "Docs" [ref=e61] [cursor=pointer]:',
    '      - /url: https://example.com/docs?utm_source=email&utm_campaign=long_tracking_param_12345',
    '  - button "Save changes" [ref=e62] [cursor=pointer]',
  ].join('\n');

  // 11. rg / grep search hits with repeated paths + minified bundle line
  const searchLog = [
    ...Array.from({ length: 18 }, (_, i) => `src/components/dashboard/panel.tsx:${i + 10}:  const token = getValue(${i});`),
    `dist/bundle.min.js:1:${'a=b;'.repeat(120)}`,
  ].join('\n');

  // 12. Roblox Studio FLog + Output stack trace
  const robloxLog = [
    ...Array.from({ length: 40 }, (_, i) => `2026-12-26T20:10:${String(i).padStart(2, '0')}.123Z,1.${i},2954,6 [FLog::LocalStorage] Save key=${i}`),
    ...Array.from({ length: 20 }, () => '2026-12-26T20:11:00.000Z,20.0,2954,6 [FLog::Output] Heartbeat tick'),
    '2026-12-26T20:11:01.000Z,21.0,2954,6 [FLog::Error] ReplicatedStorage.Combat.Hitbox:42: attempt to index nil with "Health"',
    'Stack Begin',
    "Script 'ReplicatedStorage.Combat.Hitbox', Line 42 - function applyDamage",
    "Script 'ServerScriptService.GameLoop', Line 118",
    'Stack End',
    "Infinite yield possible on 'Workspace.Arena:WaitForChild(\"SpawnPad\")'",
  ].join('\n');

  // 13. Docker BuildKit interleaved download progress with a final export.
  const dockerBuild = [
    '#1 [internal] load build definition from Dockerfile',
    '#1 transferring dockerfile: 592B done',
    '#1 DONE 0.0s',
    '#2 [1/2] FROM docker.io/library/node:22',
    ...Array.from({ length: 60 }, (_, i) => `#2 sha256:abcdef0123 ${i + 1}MB / 60MB ${i + 1}s`),
    '#2 extracting sha256:abcdef0123 0.4s',
    '#2 DONE 60.4s',
    '#3 [2/2] RUN npm ci',
    '#3 0.2 npm WARN deprecated package@example',
    '#3 DONE 0.4s',
    '#4 exporting to image',
    '#4 writing image sha256:abcdef0123 done',
    '#4 naming to docker.io/library/demo:latest done',
    '#4 DONE 0.1s',
  ].join('\n');

  // 13. Exported GitHub Actions log (runner metadata and failed step)
  const actionsLog = [
    "Current runner version: '2.330.0'",
    '##[group]Runner Image Provisioner',
    'Hosted Compute Agent',
    'Version: 20261215.1',
    'Commit: abcdef123456',
    'Build Date: 2026-12-15T12:00:00Z',
    '##[endgroup]',
    '##[group]Operating System',
    'Ubuntu',
    '24.04.3',
    'LTS',
    '##[endgroup]',
    '##[group]Runner Image',
    'Image: ubuntu-24.04',
    'Version: 20261215.1',
    'Included Software: https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md',
    '##[endgroup]',
    '##[group]Run npm test',
    'npm test',
    ...Array.from({ length: 20 }, (_, i) => `ok ${i + 1} - unit test`),
    'src/check.js:42:7: unexpected value',
    '##[warning]Retrying dependency',
    'Error: expected true',
    '    at run (src/check.js:42:7)',
    '##[error]Process completed with exit code 1.',
    '##[endgroup]',
    'Job completed: failure',
  ].map((line, i) => `2026-12-29T06:24:13.${String(i).padStart(9, '0')}Z ${line}`).join('\n');

  // webpack build with one missing import.
  const webpackLog = [
    ...Array.from({ length: 25 }, (_, i) => `asset chunk-${i}.js ${i + 10} KiB [emitted] [minimized] (name: chunk-${i})`),
    'runtime modules 663 bytes 3 modules',
    'cacheable modules 1.5 MiB',
    '  modules by path ./node_modules/ 1.4 MiB',
    ...Array.from({ length: 30 }, (_, i) => `    ./node_modules/pkg/file-${i}.js 4 KiB [built] [code generated]`),
    '  ./src/index.js 225 bytes [built] [code generated]',
    "ERROR in ./src/app.js 3:0-25",
    "Module not found: Error: Can't resolve './missing' in '/app/src'",
    ' @ ./src/index.js 1:0-20',
    'webpack 5.90.0 compiled with 1 error in 2345 ms',
  ].join('\n');

  // k6 run with per-second ticks and a failed threshold.
  const k6Log = [
    '          /\\      |‾‾| /‾‾/   /‾‾/',
    '     /\\  /  \\     |  |/  /   /  /',
    '    /  \\/    \\    |     (   /   ‾‾\\',
    '   /          \\   |  |\\  \\ |  (‾)  |',
    '  / __________ \\  |__| \\__\\ \\_____/ .io',
    '',
    '  execution: local',
    '     script: test.js',
    '  scenarios: (100.00%) 1 scenario, 10 max VUs, 40s max duration',
    ...Array.from({ length: 30 }, (_, i) => `running (${String(i).padStart(2, '0')}.0s), 10/10 VUs, ${i * 12} complete and 0 interrupted iterations`),
    ...Array.from({ length: 30 }, (_, i) => `default   [ ${String(i * 3).padStart(3, ' ')}% ] 10 VUs  ${String(i).padStart(2, '0')}.0s/30s`),
    'running (30.0s), 00/10 VUs, 360 complete and 0 interrupted iterations',
    '     ✓ status is 200',
    '     ✗ body ok',
    '      ↳  95% — ✓ 342 / ✗ 18',
    '     checks.........................: 95.00% ✓ 342 ✗ 18',
    '     http_req_duration..............: avg=110ms p(95)=620ms p(99)=900ms',
    "     ✗ 'p(95)<500' p(95)=620ms",
    'ERRO[0030] thresholds on metrics \'http_req_duration\' have been crossed',
  ].join('\n');

  // 14. Bazel build/test run with progress chatter and one failing test target.
  const bazelLog = [
    'Loading: 0 packages loaded',
    'Loading: 12 packages loaded',
    'Analyzing: target //app:server (25 packages loaded, 140 targets configured)',
    ...Array.from({ length: 40 }, (_, i) => `[${i + 1},200 / 2,400] [Prepa] Compiling app/service_${i}.cc`),
    'INFO: Analyzed target //app:server (32 packages loaded, 210 targets configured).',
    'INFO: Found 2 targets and 1 test target...',
    'WARNING: /home/dev/app/BUILD:14:11: in cc_library rule //app:core: unused dependency //lib:legacy',
    'INFO: From Compiling app/service_7.cc:',
    'app/service_7.cc:42:9: warning: unused variable legacyCount [-Wunused-variable]',
    '[2,401 / 2,402] Testing //app:tests',
    '//app:util_tests (cached) PASSED in 0.4s',
    '//app:server_tests PASSED in 1.8s',
    '==================== Test output for //app:core_tests:',
    'FAIL: //app:core_tests (see /home/dev/.cache/bazel/_bazel_dev/out/execroot/app/bazel-out/k8-fastbuild/testlogs/app/core_tests/test.log)',
    '//app:core_tests FAILED in 2.3s',
    'Executed 2 out of 3 tests: 2 tests pass and 1 fails locally.',
    'INFO: Elapsed time: 18.452s, Critical Path: 12.31s',
    'INFO: 120 processes: 40 internal, 80 linux-sandbox.',
    'FAILED: Build did NOT complete successfully (45 packages loaded, 210 targets configured)',
  ].join('\n');

  // Playwright list reporter with one failure.
  const playwrightRun = [
    'Running 62 tests using 4 workers',
    ...Array.from({ length: 60 }, (_, i) => `  ✓  ${i + 1} [chromium] › tests/app.spec.ts:${i + 3}:5 › case ${i} (${(i % 9) + 1}.2s)`),
    '  ✘  61 [chromium] › tests/app.spec.ts:300:5 › login fails (5.0s)',
    '  1) [chromium] › tests/app.spec.ts:300:5 › login fails',
    '    Error: expect(received).toBe(expected)',
    '    Expected: "Welcome"',
    '    Received: "Sign in"',
    '      at tests/app.spec.ts:302:31',
    '  1 failed',
    '  61 passed (41.0s)',
  ].join('\n');

  // curl -v against a rate-limited API.
  // zig test with one compiler error.
  const zigRun = [
    ...Array.from({ length: 50 }, (_, i) => `Test [${i + 1}/51] test.case ${i}... OK`),
    "src/main.zig:10:5: error: expected type 'u32', found 'i32'",
    '    const x: u32 = y;',
    '                   ^',
    'src/main.zig:3:1: note: function declared here',
    'Build Summary: 1/3 steps succeeded; 1 failed',
  ].join('\n');

  // cypress run with one failing spec.
  const cypressRun = [
    '  (Run Starting)',
    '  ┌──────────────────────────────┐',
    '  │ Cypress:        13.6.0       │',
    '  │ Browser:        Electron 118 │',
    '  │ Node Version:   v20.10.0     │',
    '  └──────────────────────────────┘',
    '  Running:  login.cy.js                                   (1 of 1)',
    '  Login',
    ...Array.from({ length: 40 }, (_, i) => `    ✓ case ${i} (${i + 10}ms)`),
    '    1) fails on bad password',
    '  40 passing (9s)',
    '  1 failing',
    '  1) Login',
    '       fails on bad password:',
    "     AssertionError: expected 'Welcome' to equal 'Sign in'",
    '      at Context.eval (webpack:///./cypress/e2e/login.cy.js:12:0)',
    '  (Screenshots)',
    '  -  /app/cypress/screenshots/login.cy.js/fails on bad password (failed).png   (1280x720)',
    '  (Run Finished)',
    '  │ ✖  login.cy.js                  00:09       41       40        1        -        - │',
    '    ✖  1 of 1 failed (100%)',
  ].join('\n');

  // mix test with compile chatter and one failure.
  const elixirRun = [
    '==> myapp',
    'Compiling 12 files (.ex)',
    'Generated myapp app',
    'Running ExUnit with seed: 1234, max_cases: 8',
    '',
    ...Array.from({ length: 30 }, () => '.'.repeat(60)),
    '',
    '  1) test greets (MyTest)',
    '     test/my_test.exs:5',
    '     Assertion with == failed',
    '     code:  assert 1 == 2',
    '     left:  1',
    '     right: 2',
    '',
    'Finished in 0.5 seconds (0.1s async, 0.4s sync)',
    '1801 tests, 1 failure',
  ].join('\n');

  const curlVerbose = [
    '*   Trying 93.184.216.34:443...',
    '* Connected to api.example.com (93.184.216.34) port 443',
    ...Array.from({ length: 12 }, (_, i) => `* TLSv1.3 (OUT), TLS handshake, step ${i} (${i}):`),
    '* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384',
    '> GET /v1/items HTTP/2',
    '> Host: api.example.com',
    '> User-Agent: curl/8.4.0',
    '> Accept: */*',
    '>',
    '< HTTP/2 429',
    '< content-type: application/json',
    '< retry-after: 30',
    '< server: nginx',
    '< date: Fri, 01 Jan 2027 00:00:00 GMT',
    '<',
    '{"error":"rate limited"}',
    '* Connection #0 to host api.example.com left intact',
  ].join('\n');

  return [
    { name: 'pytest (120 pass, 1 fail)', raw: pytest },
    {
      name: 'coverage.py (60 complete, 1 partial)',
      raw: [
        'Name                                  Stmts   Miss  Cover   Missing',
        '-------------------------------------------------------------------',
        ...Array.from({ length: 60 }, (_, i) => `module/pass_${i}.py                         40      0   100%`),
        'module/partial.py                         50      2    96%   12-13',
        '-------------------------------------------------------------------',
        'TOTAL                                   2450      2   100%',
      ].join('\n'),
    },
    { name: 'Python traceback (64 library frames)', raw: pythonTraceback },
    { name: 'cargo test (55 build, 140 pass, 1 fail)', raw: cargoTest },
    { name: 'vitest (80 pass, 1 fail)', raw: jsTest },
    { name: 'go test (90 pass, 1 fail)', raw: goTest },
    { name: 'git log (30 commits)', raw: gitLog },
    {
      name: 'git clone (object transfer progress)',
      raw: [
        "Cloning into 'example'...",
        'remote: Enumerating objects: 100, done.',
        ...Array.from({ length: 100 }, (_, i) => `remote: Counting objects: ${i}% (${i}/100)`),
        'remote: Counting objects: 100% (100/100), done.',
        'remote: Total 100 (delta 0), reused 0 (delta 0)',
        ...Array.from({ length: 100 }, (_, i) => `Receiving objects: ${i}% (${i}/100)`),
        'Receiving objects: 100% (100/100), 32.00 KiB | 256.00 KiB/s, done.',
      ].join('\n'),
    },
    { name: 'git diff (1 hunk, wide context)', raw: diffLines },
    { name: 'eslint (45 clean, 2 issues)', raw: lintOut },
    { name: 'unity / dotnet (60 imports, 2 err)', raw: unityLog },
    { name: 'roblox (40 FLog, 20 ticks, stack)', raw: robloxLog },
    { name: 'rg search (18 hits + minified line)', raw: searchLog },
    { name: 'playwright snapshot (45 wrappers)', raw: snapLog },
    {
      name: 'pip install (80 downloads and a conflict)',
      raw: [
        ...Array.from({ length: 80 }, (_, i) => `Using cached example_${i}-1.0.whl`),
        'ERROR: ResolutionImpossible due to conflicting dependencies',
      ].join('\n'),
    },

    { name: 'Docker build (60 transfers)', raw: dockerBuild },
    { name: 'Playwright test (60 pass, 1 fail)', raw: playwrightRun },

    { name: 'curl -v (429 response)', raw: curlVerbose },
    { name: 'zig test (50 pass, 1 error)', raw: zigRun },
    { name: 'cypress run (40 pass, 1 fail)', raw: cypressRun },
    { name: 'mix test (1800 pass, 1 fail)', raw: elixirRun },
    { name: 'webpack build (25 assets, 1 error)', raw: webpackLog },
    { name: 'k6 run (30 ticks, failed threshold)', raw: k6Log },
    { name: 'dbt run (59 ok, 1 error)', raw: dbtLog },
    { name: 'Terraform plan (40 refresh lines, replacement)', raw: terraformPlan },
    { name: 'NDJSON logs (180 info, 1 warn, 1 err)', raw: jsonLogs },
    { name: 'GitHub Actions (runner metadata, failed step)', raw: actionsLog },
    { name: 'Bazel build/test (progress chatter, 1 failed target)', raw: bazelLog },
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

function renderSideBySideSvg(pytestResult, _rawPytest, allResults) {
  const ps = pytestResult.stats;

  // Crystal-clear visual contrast: noisy wall of passing lines on the left vs
  // clean, non-truncated failure summary on the right.
  const leftLines = [
    { text: 'collected 121 items', color: '#a1a1aa' },
    { text: '', color: '#a1a1aa' },
    { text: 'test_handler_0.py::test_case_0   PASSED [ 1%]', color: '#71717a' },
    { text: 'test_handler_1.py::test_case_1   PASSED [ 2%]', color: '#71717a' },
    { text: 'test_handler_2.py::test_case_2   PASSED [ 3%]', color: '#71717a' },
    { text: 'test_handler_3.py::test_case_3   PASSED [ 4%]', color: '#71717a' },
    { text: 'test_handler_4.py::test_case_4   PASSED [ 5%]', color: '#71717a' },
    { text: 'test_handler_5.py::test_case_5   PASSED [ 6%]', color: '#71717a' },
    { text: 'test_handler_6.py::test_case_6   PASSED [ 7%]', color: '#71717a' },
    { text: '   ⋮  (113 more PASSED lines buried here)  ⋮', color: '#52525b' },
    { text: 'test_handler_7.py::test_case_119 PASSED [100%]', color: '#71717a' },
    { text: '', color: '#a1a1aa' },
    { text: '=== FAILURES ===', color: '#f87171' },
    { text: 'tests/auth/test_token.py:84', color: '#fca5a5' },
    { text: 'AssertionError: assert 200 == 401', color: '#fca5a5' },
    { text: '=== 1 failed, 120 passed in 4.18s ===', color: '#e4e4e7' },
  ];

  const rightLines = [
    { text: '[slim-ctx:pytest · exit 1]', color: '#86efac' },
    { text: `${ps.rawTokens.toLocaleString()} -> ${ps.slimTokens.toLocaleString()} tokens (-${ps.savedPct.toFixed(1)}%)`, color: '#86efac' },
    { text: '', color: '#a1a1aa' },
    { text: '... (62 passed tests hidden)', color: '#71717a' },
    { text: 'FAILED tests/auth/test_token.py:84', color: '#fca5a5' },
    { text: '  assert resp.status_code == 401', color: '#e4e4e7' },
    { text: '  AssertionError: assert 200 == 401', color: '#fca5a5' },
    { text: '... (58 passed tests hidden)', color: '#71717a' },
    { text: '', color: '#a1a1aa' },
    { text: '1 failed, 120 passed in 4.18s', color: '#fafafa' },
  ];

  const leftSvg = leftLines
    .map(
      (l, i) =>
        `<text x="58" y="${158 + i * 19}" xml:space="preserve" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" fill="${l.color}">${escapeXml(l.text)}</text>`,
    )
    .join('\n    ');

  const rightSvg = rightLines
    .map(
      (l, i) =>
        `<text x="546" y="${164 + i * 22}" xml:space="preserve" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12.5" fill="${l.color}">${escapeXml(l.text)}</text>`,
    )
    .join('\n    ');

  const barRows = allResults
    .map((r, idx) => {
      const y = 516 + idx * 32;
      const barW = 340;
      const keepW = Math.max(5, Math.round((r.stats.slimTokens / r.stats.rawTokens) * barW));
      const pctLabel = `-${r.stats.savedPct.toFixed(1)}%`;
      return `
    <text x="38" y="${y}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13" fill="#e4e4e7">${escapeXml(r.name)}</text>
    <rect x="332" y="${y - 11}" width="${barW}" height="12" rx="3" fill="#27272a"/>
    <rect x="332" y="${y - 11}" width="${keepW}" height="12" rx="3" fill="#22c55e"/>
    <text x="692" y="${y}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12.5" fill="#a1a1aa">${r.stats.rawTokens.toLocaleString()} → ${r.stats.slimTokens.toLocaleString()} tok</text>
    <text x="962" y="${y}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="600" fill="#4ade80" text-anchor="end">${pctLabel}</text>`;
    })
    .join('');

  const svgHeight = 524 + allResults.length * 32;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${svgHeight}" viewBox="0 0 1000 ${svgHeight}" role="img" aria-label="Before and after comparison showing slim-ctx cutting noisy pytest output from 2,254 tokens to 201 tokens while keeping the failure">
  <rect width="1000" height="${svgHeight}" rx="12" fill="#111113"/>

  <!-- Top title row -->
  <text x="38" y="48" font-family="ui-sans-serif, system-ui, sans-serif" font-size="22" font-weight="600" fill="#fafafa">Cut boring test &amp; log noise before your AI reads it</text>
  <text x="962" y="48" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" font-weight="600" fill="#4ade80" text-anchor="end">slim-ctx</text>
  <text x="38" y="72" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13.5" fill="#a1a1aa">Same command. Every failure kept. Passed lines and filler stripped.</text>

  <!-- Left terminal: WITHOUT slim-ctx -->
  <rect x="38" y="96" width="446" height="364" rx="8" fill="#18181b" stroke="#3f3f46" stroke-width="1"/>
  <rect x="38" y="96" width="446" height="36" rx="8" fill="#27272a"/>
  <rect x="38" y="120" width="446" height="12" fill="#27272a"/>
  <text x="58" y="119" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" font-weight="600" fill="#e4e4e7">WITHOUT  ·  pytest -v</text>
  <text x="464" y="119" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="#f87171" text-anchor="end">${ps.rawTokens.toLocaleString()} tokens</text>
  ${leftSvg}

  <!-- Arrow -->
  <text x="500" y="286" font-family="ui-sans-serif, system-ui, sans-serif" font-size="24" font-weight="600" fill="#4ade80" text-anchor="middle">→</text>

  <!-- Right terminal: WITH slim-ctx -->
  <rect x="524" y="96" width="438" height="304" rx="8" fill="#18181b" stroke="#22c55e" stroke-width="1.5"/>
  <rect x="524" y="96" width="438" height="36" rx="8" fill="#14291d"/>
  <rect x="524" y="120" width="438" height="12" fill="#14291d"/>
  <text x="544" y="119" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" font-weight="600" fill="#4ade80">WITH  ·  slim-ctx -- pytest -v</text>
  <text x="942" y="119" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="#4ade80" text-anchor="end">${ps.slimTokens.toLocaleString()} tokens</text>
  ${rightSvg}

  <!-- Big clear callout under shorter right box -->
  <rect x="524" y="414" width="438" height="46" rx="8" fill="#14291d" stroke="#166534" stroke-width="1"/>
  <text x="743" y="443" font-family="ui-sans-serif, system-ui, sans-serif" font-size="15" font-weight="600" fill="#4ade80" text-anchor="middle">${ps.savedPct.toFixed(1)}% fewer tokens sent to your AI  (${ps.rawLines} → ${ps.slimLines} lines)</text>

  <!-- Bottom measured benchmark bars -->
  <line x1="38" y1="482" x2="962" y2="482" stroke="#27272a" stroke-width="1"/>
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
      `| ${r.name} | ${r.stats.rawTokens.toLocaleString()} | ${r.stats.slimTokens.toLocaleString()} | **-${r.stats.savedPct.toFixed(1)}%** | ${r.stats.rawLines} -> ${r.stats.slimLines} |`,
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
