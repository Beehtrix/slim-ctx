# slim-ctx

Cuts passing tests, progress bars, and filler out of command output so your AI coding agent only reads what matters — every error, file path, line number, and summary.

**[Try it live in your browser →](https://greatjack12.github.io/slim-ctx/)** · [Glama](https://glama.ai/mcp/servers/GreatJack12/slim-ctx) · Zero dependencies · Node 20+ · [MIT](./LICENSE)

[![slim-ctx MCP server](https://glama.ai/mcp/servers/GreatJack12/slim-ctx/badge)](https://glama.ai/mcp/servers/GreatJack12/slim-ctx)

![Before and after comparison showing slim-ctx cutting noisy pytest output from 2,254 tokens to 201 tokens while keeping the failure](./assets/side-by-side.jpg)

## Quick start

**1. Add to your AI tool** (auto-detects 18 tools: Claude Code, Claude Desktop, Cursor, Codex CLI, Gemini CLI, Antigravity, Copilot CLI, VS Code, Windsurf, OpenCode, Cline, Roo Code, Zed, LM Studio, Amazon Q):

```bash
npx github:GreatJack12/slim-ctx init
```

Restart your AI app afterward. This backs up any existing config to `.bak` and keeps your other MCP servers.

**2. Use from any terminal folder** *(optional)*:

```bash
npm install -g github:GreatJack12/slim-ctx
```

```bash
slim-ctx -- npm test       # wrap any command (keeps exit code; add --raw to skip)
slim-ctx stats --since 7 --json  # today and six previous UTC days, using daily counters recorded since upgrade
slim-ctx stats             # view local token savings (no telemetry)
slim-ctx expand --query <text>  # inspect omitted lines from the last run (or --lines 10-40)
slim-ctx doctor            # check detected AI tools, PATH, hook & updates
slim-ctx update            # check GitHub and update to the latest commit
```

You can also pipe straight into it: `docker logs api --tail 500 | slim-ctx`.

## Shell tab completion

The CLI can print a static completion script for Bash, Zsh, Fish or PowerShell.
Run the line for your shell to enable completions for this session:

```bash
# Bash
source <(slim-ctx completions bash)

# Zsh (after compinit)
source <(slim-ctx completions zsh)
```

```fish
slim-ctx completions fish | source
```

```powershell
slim-ctx completions pwsh > slim-ctx-completions.ps1
. ./slim-ctx-completions.ps1
```

To keep completions across sessions, save the script and source it from your
shell's startup configuration. Generation only prints the script; it does not
edit your shell configuration or run the command being completed.

## Redacting credentials

Run `slim-ctx --redact -- npm test` or pipe logs into `slim-ctx --redact`. Set `redact: true` in the options to `compressOutput` or the arguments to the MCP tools `run_slim`, `compress_text` and `compress_file`. The default is off.

Filtering strips ANSI styling and replaces common bearer tokens, GitHub tokens, `sk-` keys, AWS `AKIA` access key IDs and `password=`, `secret=` or `api_key=` values with `[REDACTED]`. This happens before compression and before saving to `last-run.txt` or the MCP history. It also applies with `--raw`.

This is best-effort filtering. Short or unfamiliar keys, encoded secrets and multiline values may remain. It does not rewrite source files, command arguments passed to the shell or earlier history. Inspect sensitive logs before sharing them.

## Supported outputs

`pytest` · Python tracebacks (`python-traceback`) · `cargo test` · `vitest` · `jest` · `node --test` · Playwright test runner · Cypress · `zig build` / `zig test` · Elixir `mix` / ExUnit · `curl -v` · `go test` · `tsc` · `eslint` · `ruff` · `unity` / `dotnet` · `roblox` · `git log` · `git diff` · `git status` · `git clone/fetch/push --progress` · `rg`/`grep` · Playwright snapshots · build logs · Docker build logs · GitHub Actions logs (`gh-actions`) · Bazel build/test logs (`bazel`) · webpack and esbuild output (`bundler`) · k6 and wrk load tests (`load-test`) · dbt run and test (`dbt`) · Terraform/OpenTofu plans (`terraform`) · Semgrep/Bandit (`security-scan`) · NDJSON logs · timestamped logs

In Python tracebacks, runs of four or more consecutive `site-packages` or `dist-packages` frames keep the first and last calls in full, summarizing the middle calls on one line.

Git transfer compression folds numeric object progress while retaining final phase summaries, remote messages, rejected refs and diagnostics.

Terraform/OpenTofu plan compression folds known refresh/read status and simple unchanged attributes in in-place updates. Resource actions, sensitive notices, and diagnostics remain intact even with a token budget or quiet-on-pass option.

GitHub Actions compression strips transport timestamps and folds only recognized clean runner metadata; custom, incomplete, nested and diagnostic groups remain readable.

*(Measured live on `slim-ctx`'s own `npm test` run: `444 → 43 tokens (-90.3%)`, exit `0`.)*

<details>
<summary>Installer options &amp; uninstall</summary>

```bash
npx github:GreatJack12/slim-ctx init --dry-run                     # preview edits first
npx github:GreatJack12/slim-ctx init --target claude-code,skill    # pick specific targets
npx github:GreatJack12/slim-ctx init --target claude-hook          # auto-wrap noisy Bash calls in Claude Code
npx github:GreatJack12/slim-ctx uninstall                          # remove from AI configs
```

Available `--target` values: `claude-code`, `claude-hook`, `claude-desktop`, `cursor`, `codex`, `gemini`, `antigravity`, `copilot`, `vscode`, `vscode-user`, `windsurf`, `opencode`, `cline`, `roo-code`, `zed`, `lmstudio`, `amazonq`, `skill`, `agy-skill`.
</details>

<details>
<summary>MCP tools &amp; manual config (if you skip <code>init</code>)</summary>

Tools exposed by the MCP server: `run_slim` (accepts an optional positive-integer `timeoutMs` override in milliseconds), `compress_text`, `compress_file` (reads only the trailing chunk of large log files like Unity `Editor.log` or `%LOCALAPPDATA%\Roblox\logs\*.log` without loading the whole file into memory), `expand_output` (searches or slices omitted lines from the last 5 buffered runs; `listRuns: true` lists their ids, sizes and labels without raw text), and `get_savings`.

```json
{
  "mcpServers": {
    "slim-ctx": {
      "command": "npx",
      "args": ["-y", "github:GreatJack12/slim-ctx", "--mcp"]
    }
  }
}
```

To disable shell commands over MCP, add `"env": { "SLIM_CTX_DISABLE_RUN": "1" }` alongside
`"args"` in the server configuration and restart the server. This hides `run_slim` from
`tools/list` and rejects direct calls, including calls from clients with a cached tool list.
The other four tools remain available, including file reads through `compress_file`.
Leave the variable unset to keep command execution enabled.

Or copy [`SKILL.md`](./SKILL.md) to `.claude/skills/slim-ctx/SKILL.md`.
</details>

<details>
<summary>All CLI flags</summary>

```text
-f, --format <fmt>   auto | pytest | python-traceback | cargo-test | js-test | playwright-test | cypress | zig | elixir | curl-verbose | go-test | lint | unity-dotnet | roblox | git-diff | git-log | git-status | git-transfer | search | snapshot | build | docker-build | gh-actions | bazel | bundler | load-test | dbt | terraform | security-scan | json-lines | generic
--max-lines <n>      Soft line cap for generic fallback (default: 120)
--max-tokens <n>     Soft token cap for output, preserving diagnostics and summaries
--timeout <ms>       Wrapped command timeout in milliseconds (default: 120000, 0 disables)
--file <path>        Compress a log file instead of a command or stdin (reads only the tail)
--tail-lines <n>     With --file: number of trailing lines to read (default: 4000)
--context <n>        Unchanged lines kept around git diff hunks (default: 2)
--keep-pattern <re>  Always keep raw lines matching this regex (repeatable)
--drop-pattern <re>  Drop raw lines matching this regex, except error lines (repeatable)
--no-stats           Omit the token-savings header line
--stats-only         Print only the token-savings line (with --json: stats without the output)
--json               Output structured JSON { format, output, stats, exitCode }
--redact             Mask common secrets before compression and storage
--raw                Pass output through uncompressed
--since <days>       Show stats for the last N UTC days including today. Older lifetime totals have no daily history.
--format <fmt>       With stats, show totals and daily buckets for one output format.
--csv                With stats, export daily buckets as date,runs,rawTokens,compressedTokens,savedTokens.
--reset              Clear saved local stats (with slim-ctx stats)
--query <text>       With expand: search the last raw output (2 lines of context)
--lines <a>-<b>      With expand: show raw lines a-b (max 200 per call)
--check              Check for updates without applying them
--hook               Claude Code PreToolUse Bash auto-wrap hook
--mcp                Start stdio MCP server
```
</details>

Use `slim-ctx --timeout 300000 -- npm test` to allow five minutes for a test run.
The timeout must be a whole number from 0 to 2147483647 milliseconds. A timeout
returns exit code 124. Use `--timeout 0` to disable the timer.

Use `slim-ctx --max-tokens 500 -- npm test` to limit the compressed body to about
500 tokens (estimated at four characters per token). The stats header stays
outside the budget. Diagnostics and summaries take priority and can exceed a
small cap. Omit the flag to keep the default output. The same positive integer
option is available as `maxTokens` in `compressOutput()`, `run_slim`, `compress_text`,
and `compress_file`.

## Development

```bash
npm test
npm run bench
```
