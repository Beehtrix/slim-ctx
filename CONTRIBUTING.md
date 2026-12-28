# Contributing to slim-ctx

Thanks for contributing to `slim-ctx`. Every change should stay zero-dependency, fast, and never hide errors, stack traces, file paths, line numbers, or exit codes.

## Setup

Requires Node.js 20+.

```bash
git clone https://github.com/GreatJack12/slim-ctx.git
cd slim-ctx
npm test
npm run bench
```

## Guidelines

- **One issue per PR.** Link it with `Fixes #<number>` in the PR description.
- **Zero runtime dependencies.** Use built-in Node.js modules only.
- **Preserve diagnostics.** Compress passing tests, progress bars, and repetitive filler; never drop failures, stack traces, warnings, or summary lines.
- **Add tests** under `tests/` (`node --test`). If you add a compressor format, include a realistic fixture and a benchmark row in `scripts/benchmark.mjs`.
- **Keep CLI and MCP in sync** when adding format names (check `src/compressor.js`, `src/mcp.js`, and `README.md`).

## Before opening a PR

1. Run `npm test` and verify all tests pass.
2. Run `npm run bench` if you changed compression logic.
3. Note any environment-specific behavior you could not test locally.
