/**
 * Auto-detects noisy command output format so the compressor can preserve
 * exact diagnostics while folding runner-specific boilerplate.
 */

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
    /=== test session starts ===/i.test(sample) ||
    (/::test_/m.test(sample) && /\b(PASSED|FAILED)\b/m.test(sample)) ||
    /short test summary info/i.test(sample)
  ) {
    return 'pytest';
  }

  if (
    /^\s*running \d+ tests?\s*$/m.test(sample) &&
    /^\s*test .+ \.\.\. (ok|FAILED|ignored)/m.test(sample)
  ) {
    return 'cargo-test';
  }

  if (
    /(RUN\s+v\d+\.\d+|Test Files\s+\d+|Tests\s+\d+ passed|ℹ tests \d+)/m.test(sample) ||
    (/^\s*(?:✓|✔|×|✖)\s+.+\(\d+(?:\.\d+)?\s?ms\)/m.test(sample)) ||
    /^\s*(?:PASS|FAIL)\s+\S+\.(?:test|spec)\.[jt]sx?/m.test(sample)
  ) {
    return 'js-test';
  }

  if (
    /^\s*(?:Downloading|Compiling|Installing|Installed|Updating|Packing|Unpacking)\s+/m.test(sample) ||
    /error TS\d+:/m.test(sample) ||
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
