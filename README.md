# slim-ctx

When an AI coding agent (Claude Code, Cursor, Codex, Gemini) runs your tests, builds, or logs, it reads **hundreds of boring lines** (like `PASSED` tests and progress bars) and wastes your usage limit.

**`slim-ctx` hides the boring lines and keeps only what matters** — every failure, error, file path, line number, and final summary.

**[Try it live in your browser →](https://greatjack12.github.io/slim-ctx/)** (no install needed — paste noisy logs or open your `stats.json`).

![Before and after comparison showing slim-ctx cutting noisy pytest output from 2,254 tokens to 201 tokens while keeping the failure](./assets/side-by-side.jpg)

## Install into your AI tool in 1 command

Automatically detects **Claude Code**, **Claude Desktop**, **Cursor**, **Gemini CLI**, **Antigravity**, **VS Code**, and **Windsurf** on your machine and adds `slim-ctx` safely (creates a `.bak` backup first and keeps all your other servers):

```bash
npx github:GreatJack12/slim-ctx init
```

Preview first without editing anything:

```bash
npx github:GreatJack12/slim-ctx init --dry-run
```

Pick specific tools (including copying `SKILL.md` into the current project):

```bash
npx github:GreatJack12/slim-ctx init --target claude-code,cursor,skill
```

Remove it anytime:

```bash
npx github:GreatJack12/slim-ctx uninstall
```

### Use `slim-ctx` from any terminal folder (PowerShell, CMD, bash, zsh)

Install globally once so you can run `slim-ctx` directly without `npx`:

```bash
npm install -g github:GreatJack12/slim-ctx
```

Then run it from anywhere:

```bash
slim-ctx -- pytest -v
slim-ctx stats
slim-ctx update
```

## Or try it directly on a command

Run this inside any project folder (Node.js 20+):

```bash
npx github:GreatJack12/slim-ctx -- npm test
```

Works with `pytest`, `cargo test`, `vitest`, `jest`, `node --test`, `go test`, `tsc`, `eslint`, `ruff`, `git log`, `git diff`, build logs, and JSON logs. If you ever want the full unfiltered output back, add `--raw`.

```bash
# More examples
npx github:GreatJack12/slim-ctx -- pytest -v
npx github:GreatJack12/slim-ctx -- go test -v ./...
npx github:GreatJack12/slim-ctx -- git log -n 30
docker logs my-app --tail 500 | npx github:GreatJack12/slim-ctx

# Check total tokens saved on this machine (Unicode bar chart, local only)
npx github:GreatJack12/slim-ctx stats

# Check GitHub for updates and refresh your cached copy
npx github:GreatJack12/slim-ctx update
```

## Updating

`npx` caches GitHub packages locally, so `slim-ctx` does **not** silently pull new remote code in the background. When you want the latest version:

- Run `npx github:GreatJack12/slim-ctx update`.
- It checks `GreatJack12/slim-ctx` on GitHub and refreshes only `slim-ctx`'s own `_npx` cache folder (or runs `git pull --ff-only` if you cloned the repo).
- Restart your AI app afterward so the running MCP server picks up the new version.

## Real savings (`npm run bench`)

| Output | Raw tokens | slim-ctx tokens | Saved | Lines |
| :--- | ---: | ---: | ---: | :--- |
| pytest (120 pass, 1 fail) | 2,254 | 201 | **-91.1%** | 135 → 14 |
| cargo test (55 build, 140 pass, 1 fail) | 1,812 | 155 | **-91.4%** | 210 → 17 |
| vitest (80 pass, 1 fail) | 1,132 | 83 | **-92.7%** | 89 → 10 |
| go test (90 pass, 1 fail) | 1,658 | 50 | **-97.0%** | 185 → 6 |
| git log (30 commits) | 1,820 | 480 | **-73.6%** | 240 → 30 |
| git diff (1 hunk, wide context) | 626 | 125 | **-80.0%** | 64 → 13 |
| eslint (45 clean, 2 issues) | 463 | 70 | **-84.9%** | 50 → 5 |
| NDJSON logs (180 info, 1 warn, 1 err) | 2,736 | 35 | **-98.7%** | 182 → 4 |

*(Live check on `slim-ctx`'s own 17-test `npm test` run via MCP: `374 → 43 tokens (-88.5%)`, exit code `0` preserved.)*

## Connect it to your AI tool

**MCP Server (Claude Code, Cursor, VS Code):**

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

**Agent Skill:** Copy [`SKILL.md`](./SKILL.md) to `.claude/skills/slim-ctx/SKILL.md`.

<details>
<summary>All CLI options</summary>

```text
-f, --format <fmt>   auto | pytest | cargo-test | js-test | go-test | lint | git-diff | git-log | build | json-lines | generic
--max-lines <n>      Soft line cap for generic fallback (default: 120)
--context <n>        Unchanged lines kept around git diff hunks (default: 2)
--no-stats           Omit the token-savings header line
--json               Output structured JSON { format, output, stats, exitCode }
--raw                Disable compression (pass output straight through)
--reset              Reset saved local stats (with \`slim-ctx stats\`)
--check              Only check for updates without refreshing cache
--mcp                Start zero-dep stdio MCP server
```
</details>

## Development

```bash
npm test
npm run bench
```

## License

[MIT](./LICENSE)
