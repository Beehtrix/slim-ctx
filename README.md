# slim-ctx

Zero-dependency command output compressor for AI coding agents. Wraps noisy test, build, git, and log output so you stop burning context window on passing tests and progress bars while keeping every error, file path, line number, and summary.

![Side-by-side comparison of raw pytest output versus slim-ctx compressed output](./assets/side-by-side.svg)

## Why

Running `pytest -v`, `cargo test`, `vitest`, or `git log` inside Claude Code, Codex, Cursor, or Gemini dumps thousands of repetitive lines straight into context. `slim-ctx` removes ANSI codes, progress bars, duplicate passing lines, and unchanged context while preserving exact failure blocks and exit codes.

- Zero runtime dependencies (Node.js 20+)
- Preserves child command exit codes verbatim
- Works as a CLI wrapper, stdin pipe, stdio MCP server, or agent skill
- Escape hatch: pass `--raw` anytime to inspect uncompressed output

## Benchmarks

Reproduce locally with `npm run bench` (token estimate: `ceil(chars / 4)`):

| Output | Raw tokens | slim-ctx tokens | Saved | Lines |
| :--- | ---: | ---: | ---: | :--- |
| pytest (120 pass, 1 fail) | 2,254 | 201 | **-91.1%** | 135 -> 14 |
| cargo test (55 build, 140 pass, 1 fail) | 1,812 | 155 | **-91.4%** | 210 -> 17 |
| vitest (80 pass, 1 fail) | 1,132 | 83 | **-92.7%** | 89 -> 10 |
| git log (30 commits) | 1,820 | 480 | **-73.6%** | 240 -> 30 |
| git diff (1 hunk, wide context) | 626 | 125 | **-80.0%** | 64 -> 13 |
| NDJSON logs (180 info, 1 warn, 1 err) | 2,736 | 35 | **-98.7%** | 182 -> 4 |

## Side-by-side example (`pytest -v`)

**Before** (`2,254 tokens`, `135 lines`):

```text
============================= test session starts =============================
platform linux -- Python 3.12.8, pytest-8.3.4, pluggy-1.5.0
rootdir: /workspace/api-service
collected 121 items

tests/api/test_handler_0.py::TestSuite::test_case_0 PASSED [  1%]
... (119 more PASSED lines) ...
tests/auth/test_token.py::TestRefresh::test_expired_refresh_rejected FAILED [ 52%]
================================== FAILURES ===================================
tests/auth/test_token.py:84: in test_expired_refresh_rejected
    assert resp.status_code == 401
E   AssertionError: assert 200 == 401
======================== 1 failed, 120 passed in 4.18s ========================
```

**After** (`slim-ctx -- pytest -v` — `201 tokens`, `14 lines`):

```text
[slim-ctx:pytest · exit 1] 2,254 -> 201 tok (-91.1%) · 135 -> 14 lines
... (62 passed test lines omitted)
tests/auth/test_token.py::TestRefresh::test_expired_refresh_rejected FAILED [ 52%]
... (58 passed test lines omitted)

================================== FAILURES ===================================
______________ TestRefresh.test_expired_refresh_rejected ______________________
tests/auth/test_token.py:84: in test_expired_refresh_rejected
    assert resp.status_code == 401
E   AssertionError: assert 200 == 401
=========================== short test summary info ===========================
FAILED tests/auth/test_token.py::TestRefresh::test_expired_refresh_rejected - AssertionError: assert 200 == 401
======================== 1 failed, 120 passed in 4.18s ========================
```

## Quickstart

```bash
# Run directly without installing
npx github:GreatJack12/slim-ctx -- pytest -v
npx github:GreatJack12/slim-ctx -- cargo test
npx github:GreatJack12/slim-ctx -- git log -n 30

# Pipe mode
docker logs api --tail 500 | npx github:GreatJack12/slim-ctx

# Structured JSON output
npx github:GreatJack12/slim-ctx --json -- git diff

# Pass output verbatim when debugging a passing test
npx github:GreatJack12/slim-ctx --raw -- npm test
```

## Use with MCP (Claude Code, Cursor, VS Code)

Start the built-in zero-dependency stdio MCP server exposing `run_slim` and `compress_text`:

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

## Use as an Agent Skill

Copy [`SKILL.md`](./SKILL.md) into `.claude/skills/slim-ctx/SKILL.md` (or `~/.claude/skills/slim-ctx/SKILL.md`) so coding agents automatically wrap noisy commands.

## Options

```text
-f, --format <fmt>   auto | pytest | cargo-test | js-test | git-diff | git-log | build | json-lines | generic
--max-lines <n>      Soft line cap for generic fallback (default: 120)
--context <n>        Unchanged lines kept around git diff hunks (default: 2)
--no-stats           Omit the token-savings header line
--json               Output structured JSON { format, output, stats, exitCode }
--raw                Disable compression (pass output straight through)
--mcp                Start zero-dep stdio MCP server
```

## Development

```bash
npm test
npm run bench
```

## License

[MIT](./LICENSE)
