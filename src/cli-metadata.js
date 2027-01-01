export const SHELLS = ['bash', 'zsh', 'fish', 'pwsh'];

export const COMMANDS = {
  init: ['[--dry-run] [--target <ids>]', 'Auto-install into detected AI tools'],
  install: ['[--dry-run] [--target <ids>]', 'Alias of init'],
  uninstall: ['[--dry-run] [--target <ids>]', 'Remove slim-ctx from AI tool configs'],
  stats: ['[--json | --csv] [--format <fmt>] [--since <days> | --reset]', 'Show local token savings'],
  doctor: ['[--json]', 'Check detected AI tools, PATH, hook & updates'],
  expand: ['[--query <text>] [--regex] [--context <n>] [--lines <start>-<end>]', 'Inspect omitted lines from the last run'],
  update: ['[--check] [--json]', 'Check GitHub and refresh cached copy'],
  completions: ['<' + SHELLS.join('|') + '>', 'Print shell completion script'],
};

export const FORMATS = [
  'auto', 'pytest', 'python-traceback', 'cargo-test', 'js-test', 'playwright-test', 'cypress', 'zig', 'elixir',
  'curl-verbose', 'go-test', 'lint', 'unity-dotnet', 'roblox', 'git-diff', 'git-log', 'git-status', 'git-transfer',
  'search', 'snapshot', 'build', 'docker-build', 'gh-actions', 'bazel', 'bundler', 'load-test', 'dbt', 'terraform',
  'security-scan', 'json-lines', 'generic',
];

const TARGETS = [
  'claude-code', 'claude-hook', 'claude-desktop', 'cursor', 'codex', 'gemini', 'antigravity',
  'copilot', 'vscode', 'vscode-user', 'windsurf', 'opencode', 'cline', 'roo-code', 'zed',
  'lmstudio', 'amazonq', 'skill', 'agy-skill',
];

// Flag spellings, value placeholders, descriptions, and optional static choices.
export const FLAGS = [
  [['-f', '--format'], '<fmt>', FORMATS.join(' | '), FORMATS],
  [['--max-lines'], '<n>', 'Soft line cap for generic fallback (default: 120)'],
  [['--max-tokens'], '<n>', 'Soft token cap for output, preserving diagnostics and summaries'],
  [['--timeout'], '<ms>', 'Wrapped command timeout in milliseconds (default: 120000, 0 disables)'],
  [['--file'], '<path>', 'Compress a log file instead of a command or stdin (reads only the tail)'],
  [['--tail-lines'], '<n>', 'With --file: number of trailing lines to read (default: 4000)'],
  [['--context'], '<n>', 'Unchanged lines kept around git diff hunks (default: 2)'],
  [['--keep-pattern'], '<re>', 'Always keep raw lines matching this regex (repeatable)'],
  [['--drop-pattern'], '<re>', 'Drop raw lines matching this regex, except error lines (repeatable)'],
  [['--no-stats'], '', 'Omit the token-savings header line'],
  [['--stats-only'], '', 'Print only the token-savings line (with --json: stats without the output)'],
  [['--json'], '', 'Output structured JSON { format, output, stats }'],
  [['--redact'], '', 'Mask common secrets before saving or displaying output'],
  [['--raw'], '', 'Disable compression (pass output straight through)'],
  [['--quiet-on-pass'], '', 'Keep only the concise summary when a clean command passes'],
  [['--dry-run'], '', 'Preview config edits without writing files'],
  [['-t', '--target'], '<ids>', 'Installer target IDs (comma-separated)', TARGETS],
  [['--check'], '', 'Only check for updates without refreshing cache'],
  [['--since'], '<days>', 'With stats: show last N UTC days including today'],
  [['--csv'], '', 'With stats: export daily buckets as CSV'],
  [['--reset'], '', 'Reset saved local stats (with slim-ctx stats)'],
  [['--query'], '<text>', 'With expand: search the last raw output (2 lines of context)'],
  [['--regex'], '', 'With expand: treat --query as a regular expression'],
  [['--lines'], '<a>-<b>', 'With expand: show raw lines a-b (max 200 per call)'],
  [['--mcp'], '', 'Start zero-dep stdio MCP server'],
  [['--hook'], '', 'Claude Code PreToolUse Bash auto-wrap hook'],
  [['-h', '--help'], '', 'Show this help'],
];

export function formatHelp() {
  const usage = Object.entries(COMMANDS).map(([name, [args, desc]]) =>
    '  ' + ('slim-ctx ' + name + ' ' + args).padEnd(43) + ' ' + desc);
  const options = FLAGS.map(([names, value, desc]) =>
    '  ' + (names.join(', ') + (value ? ' ' + value : '')).padEnd(20) + ' ' + desc);
  return [
    'Usage:', ...usage,
    '  slim-ctx [options] -- <command>             Run a command and compress its output',
    '  <command> | slim-ctx [options]              Compress piped stdout/stderr',
    '',
    'Installer targets (--target):',
    '  ' + TARGETS.slice(0, 7).join(', ') + ',',
    '  ' + TARGETS.slice(7, 15).join(', ') + ',',
    '  ' + TARGETS.slice(15).join(', '),
    '',
    'Options:', ...options,
  ].join('\n');
}
