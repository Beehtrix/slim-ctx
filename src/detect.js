// Share the transfer and completed-task markers with the build compressor.
export const JVM_BUILD_PROGRESS_RE =
  /^[ \t]*(?:\[INFO\][ \t]+Download(?:ing|ed)\b|> Task :\S+[ \t]+(?:UP-TO-DATE|NO-SOURCE)[ \t]*$)/m;

/**
 * Auto-detects noisy command output format so the compressor can preserve
 * exact diagnostics while folding runner-specific boilerplate.
 */

export const GH_ACTIONS_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z[ \t]/;

export const PYTHON_TRACEBACK = 'Traceback (most recent call last):';
export const PYTHON_FRAME_RE = /^  File "([^"]+)", line (\d+), in (.+)$/;

export const COVERAGE_HEADER_RE = /^[ \t]*Name[ \t]+Stmts[ \t]+Miss(?:[ \t]+(Branch)[ \t]+BrPart)?[ \t]+Cover(?:[ \t]+Missing)?[ \t]*$/;
export const COVERAGE_SEPARATOR_RE = /^[ \t]*-{3,}[ \t]*$/;

// Resource/data addresses and exact pre-plan provider status lines.
export const TERRAFORM_REFRESH_RE = /^[\w-]+(?:\[[^\]\n]*\])?(?:\.[\w-]+(?:\[[^\]\n]*\])?)+: (?:Refreshing state\.\.\.(?: \[id=.*\])?|Reading\.\.\.|Read complete after \d+(?:ms|s|m)(?:\d+s)?(?: \[id=.*\])?)$/;

// Match only Git's numeric object-transfer progress, not arbitrary remote
// messages or similarly prefixed errors. Completed phase rows are summaries.
export const GIT_TRANSFER_PROGRESS_RE =
  /^((?:remote: )?(?:(?:Counting|Compressing|Receiving|Writing) objects|Resolving deltas)):[ \t]+(?:100|\d{1,2})%[ \t]+\(\d+\/\d+\)(?:,[ \t]+[\d.]+[ \t]+(?:bytes|[KMGT]iB)(?:[ \t]+\|[ \t]+[\d.]+[ \t]+(?:bytes|[KMGT]iB)\/s)?)?(,[ \t]+done\.)?[ \t]*$/;

function isGitTransfer(sample) {
  const lines = sample.split(/\r\n|\n|\r/);
  const phases = new Set(lines.map((line) => GIT_TRANSFER_PROGRESS_RE.exec(line)?.[1]).filter(Boolean));
  return phases.size >= 2 || (phases.size >= 1 &&
    lines.some((line) => /^(?:Cloning into '.+'\.\.\.|(?:remote: )?Enumerating objects: \d+, done\.|(?:remote: )?Total \d+ \(delta \d+\), reused \d+ \(delta \d+\)(?:, pack-reused \d+(?: \(from \d+\))?)?)[ \t]*$/.test(line)));
}

export function detectFormat(text) {
  const sample = text.slice(0, 12_000);

  if (
    /^diff --git /m.test(sample) &&
    /^@@ [+-]\d+/m.test(sample)
  ) {
    return 'git-diff';
  }

  if (/^commit [0-9a-f]{40}\s*$/m.test(sample) && /^Author:\s+/m.test(sample)) {
    return 'git-log';
  }

  if (
    /^On branch \S+/m.test(sample) &&
    /(?:Changes to be committed:|Changes not staged for commit:|Untracked files:|nothing to commit, working tree clean)/m.test(sample)
  ) {
    return 'git-status';
  }

  if (isGitTransfer(sample)) return 'git-transfer';

  // Playwright / browser accessibility tree snapshots (`- role "label" [ref=e12]:`)
  if (
    (sample.match(/^\s*-\s+(?:generic|document|main|navigation|button|link|heading|textbox|region|list|listitem|group|img|paragraph)\b.*\[ref=[^\]]+\]/gm) || []).length >= 3
  ) {
    return 'snapshot';
  }

  // Check before search: a batch of Biome diagnostics also looks like grep.
  if (isFormatterCheck(sample)) return 'lint';

  // BuildKit plain progress and the legacy builder have recognizable step headers.
  // Require corroborating build markers so ordinary Docker app logs stay generic.
  if (
    (/^#\d+ \[(?:internal|auth|\d+\/\d+|[^\]\n]+ \d+\/\d+)\] .+/m.test(sample) &&
      /^#\d+ (?:DONE\b|CACHED\b|ERROR:)/m.test(sample)) ||
    (/^Step 1\/\d+\s*:\s*FROM\s+/m.test(sample) &&
      /^(?:Sending build context to Docker daemon|\s+---> |Successfully (?:built|tagged))/m.test(sample))
  ) {
    return 'docker-build';
  }

  // Playwright test runner (list/line reporters). The banner or several
  // numbered `›` result lines must be present so other `✓` output stays js-test.
  if (
    /^Running \d+ tests? using \d+ workers?\s*$/m.test(sample) ||
    (sample.match(/^\s*(?:[✓✔✘×±-]\s+\d+\s|\[\d+\/\d+\]\s).*›/gm) || []).length >= 3
  ) {
    return 'playwright-test';
  }

  // `curl -v` / `curl -i`: connection chatter (`* `) must appear with both a
  // request (`> METHOD path HTTP/x`) and a response (`< HTTP/x`) marker.
  if (
    (sample.match(/^\* /gm) || []).length >= 2 &&
    /^> [A-Z]+ \S+ HTTP\/\d/m.test(sample) &&
    /^< HTTP\/\d/m.test(sample)
  ) {
    return 'curl-verbose';
  }

  // Zig compiler diagnostics, `zig test` progress and `zig build` summaries.
  if (
    /^\S+\.zig:\d+:\d+: (?:error|note):/m.test(sample) ||
    /^Build Summary: \d+\/\d+ steps? succeeded/m.test(sample) ||
    (sample.match(/^(?:Test \[\d+\/\d+\] |\d+\/\d+ )\S.*?\.{3}\s?(?:OK|FAIL|SKIP)\b/gm) || []).length >= 2
  ) {
    return 'zig';
  }

  // Cypress `run`: banner sections and the `Running: spec.cy.js (1 of N)` header.
  if (
    /^\s*\((?:Run Starting|Run Finished)\)\s*$/m.test(sample) ||
    /^\s*Running:\s+\S+\s+\(\d+ of \d+\)\s*$/m.test(sample)
  ) {
    return 'cypress';
  }

  // Elixir Mix compile chatter and ExUnit results.
  if (
    /^\d+ (?:doctests?, )?(?:\d+ properties, )?\d+ tests?, \d+ failures?/m.test(sample) ||
    (/^Compiling \d+ files? \(\.ex\)/m.test(sample) && /^Generated \S+ app\s*$/m.test(sample))
  ) {
    return 'elixir';
  }

  // The runner prefixes exported logs with UTC timestamps and workflow markers.
  // A timestamp alone would also match ordinary application logs.
  const actionMarker = /^##\[(?:group|endgroup|error|warning|notice|debug)\]/i;
  if (sample.split('\n').some((line) =>
    GH_ACTIONS_TIMESTAMP_RE.test(line) && actionMarker.test(line.replace(GH_ACTIONS_TIMESTAMP_RE, ''))) ||
    (/^##\[group\]/m.test(sample) && /^##\[endgroup\]/m.test(sample))) {
    return 'gh-actions';
  }

  // webpack stats output and esbuild bundle summaries. The banner, or asset rows together with module
  // groups, must be present so ordinary build logs stay `build`.
  if (
    /^webpack \d+\.\d+\.\d+ compiled /m.test(sample) ||
    (/^asset \S+ [\d.]+ (?:bytes|[KMG]iB)\b/m.test(sample) &&
      /^(?:cacheable modules|runtime modules|orphan modules|modules by path) /m.test(sample)) ||
    (/^\s*⚡ Done in \d+ms/m.test(sample) && /^\s+\S+\s+[\d.]+[kmg]?b\s*$/im.test(sample))
  ) {
    return 'bundler';
  }

  // k6 run: the `running (..), n/m VUs` ticks, the scenarios block or the http_req_* summary metrics; wrk:
  // its `Running Ns test @ url` banner with the thread stats
  if (
    /^running \([\d.ms]+\), \d+\/\d+ VUs/m.test(sample) ||
    (/^\s*scenarios: \(/m.test(sample) && /^\s*execution: /m.test(sample)) ||
    /^\s*http_req_duration\.{2,}:/m.test(sample) ||
    (/^Running \d+[smh] test @ /m.test(sample) && /^\s+Thread Stats /m.test(sample))
  ) {
    return 'load-test';
  }

  // dbt run / dbt test: the `Running with dbt=` banner, `n of m OK|PASS|...` rows, or the final Done line
  if (
    /^(?:\d{2}:\d{2}:\d{2}\s+)?Running with dbt=/m.test(sample) ||
    /^(?:\d{2}:\d{2}:\d{2}\s+)?Done\. PASS=\d+ WARN=\d+ ERROR=\d+/m.test(sample) ||
    (sample.match(/^(?:\d{2}:\d{2}:\d{2}\s+)?\d+ of \d+ (?:START|OK|PASS|WARN|FAIL|ERROR|SKIP)\b/gm) || []).length >= 3
  ) {
    return 'dbt';
  }

  // Bazel build/test logs: action progress, INFO banners or test results. Checked
  // before the search heuristic: Bazel compiler diagnostics look like `path:line:col`.
  const bazelProgress = /^\[\d[\d,]* \/ [\d,]+\] /m.test(sample) ||
    /^(?:Loading|Analyzing): .+$/m.test(sample);
  const bazelBanner = /^(?:INFO|WARNING|ERROR): (?:Analyzed (?:target|targets|\d+)|Found \d+ targets?|Build completed|Build did NOT complete|Elapsed time:|There were \d+|From |Running command line|Build options)/m.test(sample);
  const bazelTest = /^\/\/\S+:\S+\s+(?:\(cached\)\s+)?(?:PASSED|FAILED|TIMEOUT|NO STATUS)/m.test(sample) ||
    /^(?:FAIL|ERROR): \/\/\S+:\S+/m.test(sample) ||
    /^Executed \d+ out of \d+ tests?/m.test(sample);
  if ([bazelProgress, bazelBanner, bazelTest].filter(Boolean).length >= 2) {
    return 'bazel';
  }

  // Terraform and OpenTofu share human-readable plan output. The introduction
  // and numeric summary are distinctive; do not match generic "Plan:" headings.
  if (/^(?:Terraform|OpenTofu) (?:used the selected providers|will perform the following actions|planned the following actions|has compared your real infrastructure|encountered an error while generating this plan)\b/m.test(sample) ||
      /^Plan: \d+ to add, \d+ to change, \d+ to destroy\.$/m.test(sample) ||
      sample.split("\n").filter((line) => TERRAFORM_REFRESH_RE.test(line)).length >= 2) {
    return 'terraform';
  }

  // Semgrep / Bandit security scan output
  if (
    (/^>> Issue: \[B\d+:/m.test(sample) && /(?:Severity:|Confidence:|Location:)/m.test(sample)) ||
    (/^Run started:/m.test(sample) && /^Test results:/m.test(sample)) ||
    (/^Scan Summary/m.test(sample) && /(?:Findings|CODE FINDINGS|Semgrep)/i.test(sample)) ||
    (/^\s*❯❱\s+\S+/m.test(sample) && /^\s*Details:\s+https?:\/\//m.test(sample))
  ) {
    return 'security-scan';
  }

  // Broad grep / rg / findstr output with repeated `path:line:text` lines (skip ISO timestamps!)
  const searchLines = sample
    .split('\n')
    .filter(
      (l) =>
        !/^\s*\[?\d{4}-\d{2}-\d{2}[T ]/.test(l) &&
        /^(?:[A-Za-z]:\\)?(?:[\w.-]+[\\/])*[\w.-]+\.[A-Za-z0-9]+:\d+:(?:\d+:)?\s*.+/.test(l),
    );
  if (searchLines.length >= 6 && !/^diff --git /m.test(sample) && !/error TS\d+:/m.test(sample) && !/:\d+:\d+:\s+[A-Z]{1,4}\d{3,4}\b/m.test(sample)) {
    return 'search';
  }

  if (
    /=== test session starts ===/i.test(sample) ||
    (/::test_/m.test(sample) && /\b(PASSED|FAILED)\b/m.test(sample)) ||
    /short test summary info/i.test(sample)
  ) {
    return 'pytest';
  }

  // A standalone coverage.py report starts with the table header and divider.
  const coverageLines = sample.split('\n');
  const firstCoverageLine = coverageLines.findIndex((line) => line.trim() !== '');
  if (firstCoverageLine >= 0 && COVERAGE_HEADER_RE.test(coverageLines[firstCoverageLine]) &&
      COVERAGE_SEPARATOR_RE.test(coverageLines[firstCoverageLine + 1] ?? '')) return 'pytest';

  // Require a frame immediately after the header. Pytest owns its embedded traces.
  if (sample.includes(PYTHON_TRACEBACK) && sample.split('\n').some((line, i, lines) =>
    line === PYTHON_TRACEBACK && PYTHON_FRAME_RE.test(lines[i + 1]))) {
    return 'python-traceback';
  }

  if (
    /^\s*running \d+ tests?\s*$/m.test(sample) &&
    /^\s*test .+ \.\.\. (ok|FAILED|ignored)/m.test(sample)
  ) {
    return 'cargo-test';
  }

  if (
    /(RUN\s+v\d+\.\d+|Test Files\s+\d+|Tests\s+\d+ passed|ℹ tests \d+)/m.test(sample) ||
    /^bun test v\d/m.test(sample) ||
    /^running \d+ tests? from .+_test\.[cm]?[jt]sx?\s*$/m.test(sample) ||
    (/^\s*(?:✓|✔|×|✖)\s+.+\(\d+(?:\.\d+)?\s?ms\)/m.test(sample)) ||
    /^\s*(?:PASS|FAIL)\s+\S+\.(?:test|spec)\.[jt]sx?/m.test(sample)
  ) {
    return 'js-test';
  }

  if (
    /^\s*=== RUN\s+\S+/m.test(sample) &&
    (/^\s*--- (?:PASS|FAIL|SKIP):\s+\S+/m.test(sample) || /^(?:PASS|FAIL)\s*$/m.test(sample))
  ) {
    return 'go-test';
  }

  if (
    /error TS\d+:/m.test(sample) ||
    /Found \d+ errors? in \d+ files?/m.test(sample) ||
    (/^\s*\d+:\d+\s+(?:error|warning)\s+.+\s{2,}\S+/m.test(sample) &&
      (/\b\d+ problems? \(\d+ errors?, \d+ warnings?\)/m.test(sample) || /^\s*[\\/A-Za-z0-9_.:-]+\.[cm]?[jt]sx?\s*$/m.test(sample))) ||
    (/^\S+:\d+:\d+:\s+[A-Z]{1,4}\d{3,4}\b/m.test(sample)) ||
    (/^[A-Z]{1,4}\d{3,4}\s+/m.test(sample) && /^--> .+:\d+:\d+/m.test(sample))
  ) {
    return 'lint';
  }

  if (
    /\[FLog::[A-Za-z0-9_]+\]/m.test(sample) ||
    (/(?:^|\n)\s*Stack Begin\s*$/m.test(sample) && /(?:^|\n)\s*Stack End\s*$/m.test(sample)) ||
    /Requested module experienced an error while loading|Infinite yield possible on '/m.test(sample)
  ) {
    return 'roblox';
  }

  if (
    /^\s*(?:Mono path\[0\]|Initialize engine version:|Start importing Assets\/|Refreshing native plugins|\[Physics::Module\])/m.test(sample) ||
    /(?:error|warning) CS\d{4}:/m.test(sample) ||
    (/Determining projects to restore\.\.\./m.test(sample) && /(?:Build (?:succeeded|FAILED)\.|Passed!\s+-\s+Failed:|Failed!\s+-\s+Failed:)/m.test(sample)) ||
    /^(?:Passed|Failed)!\s+-\s+Failed:\s+\d+,\s+Passed:\s+\d+/m.test(sample)
  ) {
    return 'unity-dotnet';
  }

  if (
    JVM_BUILD_PROGRESS_RE.test(sample) ||
    /^\s*(?:Downloading|Compiling|Installing|Installed|Updating|Packing|Unpacking|Collecting|Using cached|Progress: resolved|npm http (?:fetch|cache)|added \d+ packages?|Successfully installed)\s+/m.test(sample) ||
    /^\s*error\[E\d+\]:/m.test(sample)
  ) {
    return 'build';
  }

  const nonEmpty = sample.split('\n').filter((l) => l.trim().startsWith('{'));
  if (nonEmpty.length >= 4) {
    let parsed = 0;
    for (const line of nonEmpty.slice(0, 8)) {
      try {
        JSON.parse(line);
        parsed += 1;
      } catch {
        // Not valid NDJSON line
      }
    }
    if (parsed >= Math.min(4, nonEmpty.length)) {
      return 'json-lines';
    }
  }

  return 'generic';
}

export function isFormatterCheck(sample) {
  return (
    /^Checking formatting\.\.\.$/m.test(sample) ||
    /^All matched files use Prettier code style!/m.test(sample) ||
    /^\[warn\] Code style issues found in /m.test(sample) ||
    /^Checked \d+ files? in .+\. (?:No fixes applied|Fixed \d+)/m.test(sample) ||
    /^.+:\d+:\d+ (?:lint|assist|suppressions)\//m.test(sample)
  );
}
