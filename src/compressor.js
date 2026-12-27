/**
 * Format-aware, zero-dependency output compressor for AI coding agents.
 * Strips ANSI/progress noise and folds passing/repetitive lines while keeping
 * every error, warning, stack trace header, file path, line number, and summary.
 */

import { detectFormat } from './detect.js';

const ANSI_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1B\\)|[@-Z\\-_])/g;

const ERROR_LINE_RE =
  /\b(error|err|fail|failed|failure|exception|traceback|panic|panicked|fatal|assertionerror|syntaxerror|typeerror|referenceerror|segfault|not ok|error\[e\d+\]|error ts\d+|caused by)\b/i;

export function estimateTokens(text) {
  if (!text) return 0;
  // Standard heuristic (~4 chars/token for English/code mix)
  return Math.ceil(text.length / 4);
}

/**
 * Remove ANSI escape sequences and simulate terminal carriage-return overwrites
 * so progress bars collapse to their final state instead of repeating 500×.
 */
export function cleanTerminalText(raw) {
  const noAnsi = String(raw ?? '').replace(ANSI_RE, '');
  const lines = noAnsi.replace(/\r\n/g, '\n').split('\n');
  const resolved = [];

  for (const line of lines) {
    if (!line.includes('\r')) {
      resolved.push(line);
      continue;
    }
    const parts = line.split('\r').filter((p) => p.length > 0);
    resolved.push(parts.length > 0 ? parts[parts.length - 1] : '');
  }

  return resolved.join('\n');
}

function collapseConsecutiveDuplicates(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    let j = i + 1;
    while (j < lines.length && lines[j] === line) j += 1;
    out.push(line);
    const count = j - i;
    if (count > 2) {
      out.push(`  ... (repeated ${count - 1} more times)`);
    } else if (count === 2) {
      out.push(line);
    }
    i = j;
  }
  return out;
}

function compressPytest(lines) {
  const out = [];
  let passedOmitted = 0;
  let inFailureSection = false;
  let inSummary = false;

  const flushPassed = () => {
    if (passedOmitted > 0) {
      out.push(`... (${passedOmitted} passed test lines omitted)`);
      passedOmitted = 0;
    }
  };

  for (const line of lines) {
    if (/^={2,}\s*(FAILURES|ERRORS)\s*={2,}/.test(line)) {
      flushPassed();
      inFailureSection = true;
      inSummary = false;
      out.push(line);
      continue;
    }
    if (/^={2,}\s*(short test summary info|warnings summary)\s*={2,}/i.test(line)) {
      flushPassed();
      inFailureSection = false;
      inSummary = true;
      out.push(line);
      continue;
    }
    if (/^={2,}.*\b(passed|failed|error|skipped|deselected|xfailed)\b.*={2,}$/i.test(line)) {
      flushPassed();
      inFailureSection = false;
      inSummary = false;
      out.push(line);
      continue;
    }

    if (inFailureSection || inSummary) {
      out.push(line);
      continue;
    }

    if (/\bPASSED\b/.test(line) && !/\bFAILED\b|\bERROR\b/.test(line)) {
      passedOmitted += 1;
      continue;
    }
    if (/^(\.|\s)+$/.test(line) && line.trim().length > 0) {
      passedOmitted += line.replace(/\s+/g, '').length;
      continue;
    }
    if (/^(platform |cachedir:|rootdir:|configfile:|plugins:|collected )/i.test(line)) {
      continue;
    }

    flushPassed();
    out.push(line);
  }
  flushPassed();
  return out;
}

function compressCargoTest(lines) {
  const out = [];
  let okOmitted = 0;
  let buildOmitted = 0;
  let inFailures = false;

  const flush = () => {
    if (buildOmitted > 0) {
      out.push(`... (${buildOmitted} compiling/downloading lines omitted)`);
      buildOmitted = 0;
    }
    if (okOmitted > 0) {
      out.push(`... (${okOmitted} passing tests omitted)`);
      okOmitted = 0;
    }
  };

  for (const line of lines) {
    if (/^\s*(Compiling|Downloading|Downloaded|Fresh|Checking)\s+/.test(line)) {
      buildOmitted += 1;
      continue;
    }
    if (/^failures:/.test(line)) {
      flush();
      inFailures = true;
      out.push(line);
      continue;
    }
    if (/^test result:/.test(line)) {
      flush();
      inFailures = false;
      out.push(line);
      continue;
    }
    if (inFailures) {
      out.push(line);
      continue;
    }
    if (/^\s*test .+ \.\.\. ok\s*$/.test(line)) {
      okOmitted += 1;
      continue;
    }
    if (/^\s*test .+ \.\.\. ignored\b/.test(line)) {
      continue;
    }
    if (line.trim() === '' && okOmitted > 0) {
      continue;
    }
    flush();
    out.push(line);
  }
  flush();
  return out;
}

function compressJsTest(lines) {
  const out = [];
  let passOmitted = 0;
  let inError = false;

  const flushPass = () => {
    if (passOmitted > 0) {
      out.push(`... (${passOmitted} passing test lines omitted)`);
      passOmitted = 0;
    }
  };

  for (const line of lines) {
    // Summary lines always stay
    if (/^\s*(Test Files|Tests|Start at|Duration|ℹ (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms))/.test(line)) {
      flushPass();
      inError = false;
      out.push(line);
      continue;
    }
    if (/^\s*(FAIL|×|✖|not ok|AssertionError|Error:|⎯{3,})/.test(line)) {
      flushPass();
      inError = true;
      out.push(line);
      continue;
    }
    if (inError) {
      if (/^\s*(PASS|✓|✔|ok \d+)\s+/.test(line)) {
        inError = false;
        passOmitted += 1;
        continue;
      }
      out.push(line);
      continue;
    }
    if (
      /^\s*(PASS|✓|✔|ok \d+)\s+/.test(line) ||
      /^\s*·\s+/.test(line)
    ) {
      passOmitted += 1;
      continue;
    }
    if (/^\s*>\s*$/.test(line)) continue;
    flushPass();
    out.push(line);
  }
  flushPass();
  return out;
}

function compressGitDiff(lines, contextLines = 2) {
  const out = [];
  let hunkLines = [];
  let inHunk = false;

  const flushHunk = () => {
    if (hunkLines.length === 0) return;
    const keep = new Set();
    for (let i = 0; i < hunkLines.length; i += 1) {
      const l = hunkLines[i];
      if (l.startsWith('+') || l.startsWith('-') || l.startsWith('\\')) {
        for (let k = Math.max(0, i - contextLines); k <= Math.min(hunkLines.length - 1, i + contextLines); k += 1) {
          keep.add(k);
        }
      }
    }
    let omitted = 0;
    for (let i = 0; i < hunkLines.length; i += 1) {
      if (keep.has(i)) {
        if (omitted > 0) {
          out.push(`  ... (${omitted} unchanged context lines)`);
          omitted = 0;
        }
        out.push(hunkLines[i]);
      } else {
        omitted += 1;
      }
    }
    if (omitted > 0) {
      out.push(`  ... (${omitted} unchanged context lines)`);
    }
    hunkLines = [];
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
      flushHunk();
      inHunk = false;
      out.push(line);
      continue;
    }
    if (line.startsWith('index ') || line.startsWith('new file mode') || line.startsWith('deleted file mode')) {
      continue;
    }
    if (line.startsWith('@@ ')) {
      flushHunk();
      inHunk = true;
      out.push(line);
      continue;
    }
    if (inHunk) {
      hunkLines.push(line);
    } else {
      out.push(line);
    }
  }
  flushHunk();
  return out;
}

function compressGitLog(lines) {
  const out = [];
  let hash = '';
  let author = '';
  let date = '';
  let message = '';

  const flush = () => {
    if (!hash) return;
    const shortHash = hash.slice(0, 7);
    const shortDate = date ? date.slice(0, 10) : '';
    const shortAuthor = author.replace(/\s*<[^>]*>/, '').trim();
    const parts = [shortHash, shortDate, shortAuthor, message].filter(Boolean);
    out.push(parts.join(' | '));
    hash = '';
    author = '';
    date = '';
    message = '';
  };

  for (const line of lines) {
    const commitMatch = line.match(/^commit ([0-9a-f]{40})/i);
    if (commitMatch) {
      flush();
      hash = commitMatch[1];
      continue;
    }
    if (line.startsWith('Author:')) {
      author = line.slice(7).trim();
      continue;
    }
    if (line.startsWith('Date:')) {
      const raw = line.slice(5).trim();
      const parsed = new Date(raw);
      date = Number.isNaN(parsed.getTime()) ? raw.slice(0, 16) : parsed.toISOString();
      continue;
    }
    if (line.startsWith('Merge:')) continue;
    const trimmed = line.trim();
    if (trimmed && !message) {
      message = trimmed;
    }
  }
  flush();
  return out;
}

function compressGoTest(lines) {
  const out = [];
  let passOmitted = 0;
  let pendingLines = [];
  let inFailure = false;

  const flushPass = () => {
    if (passOmitted > 0) {
      out.push(`... (${passOmitted} passing tests omitted)`);
      passOmitted = 0;
    }
  };

  const flushPending = () => {
    if (pendingLines.length > 0) {
      flushPass();
      out.push(...pendingLines);
      pendingLines = [];
    }
  };

  for (const line of lines) {
    if (/^\s*===\s*(?:RUN|PAUSE|CONT)\s+/.test(line)) {
      if (inFailure && pendingLines.length > 0) {
        flushPending();
      } else {
        pendingLines = [];
      }
      inFailure = false;
      continue;
    }
    if (/^\s*---\s*PASS:\s+/.test(line)) {
      pendingLines = [];
      inFailure = false;
      passOmitted += 1;
      continue;
    }
    if (/^\s*---\s*SKIP:\s+/.test(line)) {
      pendingLines = [];
      inFailure = false;
      continue;
    }
    if (/^\s*---\s*FAIL:\s+/.test(line)) {
      flushPending();
      flushPass();
      inFailure = true;
      out.push(line);
      continue;
    }
    if (/^(?:PASS|FAIL)\s*$/.test(line) || /^(?:ok|FAIL|\?)\s+\S+/.test(line)) {
      if (inFailure) flushPending();
      flushPass();
      inFailure = false;
      pendingLines = [];
      out.push(line);
      continue;
    }
    if (/^panic:/i.test(line) || /^goroutine \d+/i.test(line)) {
      flushPending();
      flushPass();
      inFailure = true;
      out.push(line);
      continue;
    }
    if (inFailure) {
      out.push(line);
    } else if (line.trim().length > 0) {
      // Go prints t.Log / t.Errorf lines above `--- FAIL:`. Buffer until verdict.
      pendingLines.push(line);
    }
  }
  if (inFailure) flushPending();
  flushPass();
  return out;
}

function compressLint(lines) {
  const out = [];
  let noiseOmitted = 0;
  let pendingFile = null;
  let fileHasIssue = false;

  const flushNoise = () => {
    if (noiseOmitted > 0) {
      out.push(`... (${noiseOmitted} clean/progress lines omitted)`);
      noiseOmitted = 0;
    }
  };

  const isIssueLine = (line) =>
    /error TS\d+:/i.test(line) ||
    /^\s*\d+:\d+\s+(?:error|warning)\s+/i.test(line) ||
    /^\S+:\d+:\d+:\s+[A-Z]{1,4}\d{3,4}\b/.test(line) ||
    /^[A-Z]{1,4}\d{3,4}\s+/.test(line) ||
    /^(?:-->|\s*\d*\s*\||help:|note:)/.test(line) ||
    /^\s*Found \d+ errors?/i.test(line) ||
    /^\s*[✖×]\s*\d+ problems?/i.test(line) ||
    /^\s*Errors\s+Files\s*$/i.test(line) ||
    /^\s*\d+\s+\S+\.[cm]?[jt]sx?:\d+/i.test(line) ||
    ERROR_LINE_RE.test(line);

  const isFileHeader = (line) =>
    /^(?:[A-Za-z]:\\|\/|\.?[\\/]?[\w.-]+(?:[\\/][\w.-]+)*\.[A-Za-z0-9]{1,8})\s*$/.test(line.trim()) &&
    !/\s{2,}/.test(line.trim());

  const isCleanNoise = (line) =>
    /^\s*(?:Checking|Linting|Scanning|Analyzing|Formatting|Processing|Passed|Skipping)\b/i.test(line) ||
    /\(unchanged\)\s*$/i.test(line) ||
    /\b\d+ms\s*$/.test(line) ||
    /^\s*✓\s+/.test(line) ||
    /^\s*All checks passed!?/i.test(line);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (pendingFile && !fileHasIssue) {
        pendingFile = null;
      }
      continue;
    }
    if (isCleanNoise(line)) {
      if (pendingFile && !fileHasIssue) {
        noiseOmitted += 1;
        pendingFile = null;
      }
      noiseOmitted += 1;
      continue;
    }
    if (isIssueLine(line)) {
      flushNoise();
      if (pendingFile && !fileHasIssue) {
        out.push(pendingFile);
        fileHasIssue = true;
      }
      out.push(line);
      continue;
    }
    if (isFileHeader(line)) {
      if (pendingFile && !fileHasIssue) {
        noiseOmitted += 1;
      }
      pendingFile = line;
      fileHasIssue = false;
      continue;
    }
    flushNoise();
    out.push(line);
  }
  if (pendingFile && !fileHasIssue) {
    noiseOmitted += 1;
  }
  flushNoise();
  return out;
}

function compressUnityDotnet(lines) {
  const out = [];
  let noiseOmitted = 0;

  const flushNoise = () => {
    if (noiseOmitted > 0) {
      out.push(`... (${noiseOmitted} import/restore/boilerplate lines omitted)`);
      noiseOmitted = 0;
    }
  };

  const isKeepLine = (line) =>
    /(?:error|warning) CS\d{4}:/i.test(line) ||
    /Shader error in/i.test(line) ||
    /(?:NullReference|Argument|InvalidOperation|MissingReference|IndexOutOfRange|Assertion)Exception/i.test(line) ||
    /^(?:Build (?:succeeded|FAILED)\.|(?:Passed|Failed)!\s+-\s+Failed:|\s*\d+\s+(?:Warning|Error)\(s\)|Time Elapsed )/i.test(line) ||
    ERROR_LINE_RE.test(line);

  const isNoiseLine = (line) =>
    /^\s*(?:Start importing |Done importing asset:|-> \(artifact id:|Refreshing native plugins|Unloading \d+|Total:\s+[\d.]+\s*ms|Reloading assemblies|Platform modules|Mono path\[|Mono config path|Initialize engine version|\[Subsystems\]|GfxDevice:|Renderer:|Vendor:|VRAM:|Determining projects to restore|All projects are up-to-date|Restored |Restore complete|Compressing |Updating assets|AssetDatabase|Begin MonoManager ReloadAssembly|End MonoManager ReloadAssembly)/i.test(
      line,
    ) ||
    /^\s*Microsoft \(R\) Build Engine/i.test(line) ||
    /^\s*Copyright \(C\) Microsoft Corporation/i.test(line) ||
    /^\s*Build started /i.test(line);

  for (const line of lines) {
    if (isKeepLine(line)) {
      flushNoise();
      out.push(line);
      continue;
    }
    if (isNoiseLine(line)) {
      noiseOmitted += 1;
      continue;
    }
    if (line.trim() === '' && noiseOmitted > 0) {
      continue;
    }
    flushNoise();
    out.push(line);
  }
  flushNoise();
  return out;
}

function collapseTimestampedDuplicates(lines) {
  const TS_PREFIX_RE = /^(?:\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\]?\s+|\[\d{2}:\d{2}:\d{2}\]\s+)/;
  const keyOf = (line) => (ERROR_LINE_RE.test(line) ? null : line.replace(TS_PREFIX_RE, '').trim());
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const key = keyOf(lines[i]);
    if (!key) {
      out.push(lines[i]);
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < lines.length && keyOf(lines[j]) === key) j += 1;
    const count = j - i;
    out.push(lines[i]);
    if (count > 2) {
      out.push(`  ... (${count - 1} similar lines with different timestamps omitted)`);
    } else if (count === 2) {
      out.push(lines[i + 1]);
    }
    i = j;
  }
  return out;
}

function compressBuild(lines) {
  const out = [];
  let noiseOmitted = 0;

  const flushNoise = () => {
    if (noiseOmitted > 0) {
      out.push(`... (${noiseOmitted} download/compile/install lines omitted)`);
      noiseOmitted = 0;
    }
  };

  for (const line of lines) {
    if (
      /^\s*(Downloading|Downloaded|Compiling|Installing|Installed|Updating|Packing|Unpacking|Preparing|Collecting|Using cached|Requirement already satisfied|Fresh|Checking|added \d+ packages)\b/i.test(
        line,
      ) &&
      !ERROR_LINE_RE.test(line)
    ) {
      noiseOmitted += 1;
      continue;
    }
    if (/^\s*$/.test(line) && noiseOmitted > 0) {
      continue;
    }
    flushNoise();
    out.push(line);
  }
  flushNoise();
  return out;
}

function compressJsonLines(lines) {
  const errors = [];
  const groups = new Map();
  const nonJson = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!trimmed.startsWith('{')) {
      nonJson.push(line);
      continue;
    }
    try {
      const obj = JSON.parse(trimmed);
      const level = String(obj.level || obj.severity || obj.lvl || 'info').toLowerCase();
      const msg = String(obj.msg || obj.message || obj.event || trimmed.slice(0, 80));
      if (['error', 'fatal', 'critical', 'warn', 'warning'].includes(level)) {
        errors.push(`[${level}] ${msg}${obj.err || obj.error ? ` — ${obj.err || obj.error}` : ''}`);
      } else {
        const key = `${level}|${msg}`;
        groups.set(key, (groups.get(key) || 0) + 1);
      }
    } catch {
      nonJson.push(line);
    }
  }

  const out = [];
  for (const [key, count] of groups.entries()) {
    const [level, msg] = key.split('|');
    out.push(count > 1 ? `[${level}] ${msg} (×${count})` : `[${level}] ${msg}`);
  }
  if (errors.length > 0) {
    out.push('--- warnings/errors ---');
    out.push(...collapseConsecutiveDuplicates(errors));
  }
  if (nonJson.length > 0) {
    out.push(...collapseConsecutiveDuplicates(nonJson));
  }
  return out;
}

function compressGeneric(lines, maxLines) {
  const deduped = collapseTimestampedDuplicates(collapseConsecutiveDuplicates(lines));
  if (deduped.length <= maxLines) return deduped;

  const headSize = Math.min(20, Math.floor(maxLines * 0.2));
  const tailSize = Math.min(30, Math.floor(maxLines * 0.3));
  const keepIndices = new Set();

  for (let i = 0; i < headSize; i += 1) keepIndices.add(i);
  for (let i = Math.max(0, deduped.length - tailSize); i < deduped.length; i += 1) {
    keepIndices.add(i);
  }
  for (let i = headSize; i < deduped.length - tailSize; i += 1) {
    if (ERROR_LINE_RE.test(deduped[i])) {
      keepIndices.add(i);
      if (i + 1 < deduped.length) keepIndices.add(i + 1);
    }
  }

  const sorted = [...keepIndices].sort((a, b) => a - b);
  const out = [];
  let prev = -1;
  for (const idx of sorted) {
    if (prev !== -1 && idx > prev + 1) {
      out.push(`... (${idx - prev - 1} lines omitted)`);
    }
    out.push(deduped[idx]);
    prev = idx;
  }
  return out;
}

/**
 * Compresses noisy command output while preserving diagnostics and summaries.
 *
 * @param {string} rawText
 * @param {object} [options]
 * @param {string} [options.format] Force a format instead of auto-detecting
 * @param {number} [options.maxLines] Soft cap for generic fallback (default 120)
 * @param {number} [options.contextLines] Context lines kept around git diffs (default 2)
 */
export function compressOutput(rawText, options = {}) {
  const raw = String(rawText ?? '');
  const cleaned = cleanTerminalText(raw);
  const rawLines = cleaned.split('\n');
  const format = options.format && options.format !== 'auto' ? options.format : detectFormat(cleaned);
  const maxLines = options.maxLines ?? 120;
  const contextLines = options.contextLines ?? 2;

  let resultLines;
  switch (format) {
    case 'pytest':
      resultLines = compressPytest(rawLines);
      break;
    case 'cargo-test':
      resultLines = compressCargoTest(rawLines);
      break;
    case 'js-test':
      resultLines = compressJsTest(rawLines);
      break;
    case 'git-diff':
      resultLines = compressGitDiff(rawLines, contextLines);
      break;
    case 'git-log':
      resultLines = compressGitLog(rawLines);
      break;
    case 'go-test':
      resultLines = compressGoTest(rawLines);
      break;
    case 'lint':
      resultLines = compressLint(rawLines);
      break;
    case 'unity-dotnet':
      resultLines = compressUnityDotnet(rawLines);
      break;
    case 'build':
      resultLines = compressBuild(rawLines);
      break;
    case 'json-lines':
      resultLines = compressJsonLines(rawLines);
      break;
    default:
      resultLines = compressGeneric(rawLines, maxLines);
      break;
  }

  resultLines = collapseConsecutiveDuplicates(resultLines);

  // Strip consecutive blank lines
  const finalLines = [];
  let lastBlank = false;
  for (const line of resultLines) {
    const isBlank = line.trim().length === 0;
    if (isBlank && lastBlank) continue;
    finalLines.push(line);
    lastBlank = isBlank;
  }

  const output = finalLines.join('\n').trim();
  const rawTokens = estimateTokens(raw);
  const slimTokens = estimateTokens(output);
  const savedTokens = Math.max(0, rawTokens - slimTokens);
  const savedPct = rawTokens > 0 ? Number((((rawTokens - slimTokens) / rawTokens) * 100).toFixed(1)) : 0;

  const utf8Bytes = (s) =>
    typeof Buffer !== 'undefined' ? Buffer.byteLength(s, 'utf8') : new TextEncoder().encode(s).length;

  return {
    format,
    output,
    stats: {
      rawLines: rawLines.length,
      slimLines: finalLines.length,
      rawBytes: utf8Bytes(raw),
      slimBytes: utf8Bytes(output),
      rawTokens,
      slimTokens,
      savedTokens,
      savedPct,
    },
  };
}

export function formatStatsLine(result, exitCode = null) {
  const s = result.stats;
  const exit = exitCode === null ? '' : ` · exit ${exitCode}`;
  return `[slim-ctx:${result.format}${exit}] ${s.rawTokens.toLocaleString()} -> ${s.slimTokens.toLocaleString()} tok (-${s.savedPct.toFixed(1)}%) · ${s.rawLines} -> ${s.slimLines} lines`;
}
