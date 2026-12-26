---
name: slim-ctx
description: Wrap noisy test, build, git, and log commands with `slim-ctx` to keep context windows lean while preserving every error, warning, path, line number, and summary.
---

# slim-ctx

When running noisy shell commands (`pytest`, `cargo test`, `vitest`, `jest`, `node --test`, `git log`, `git diff`, `npm ci`, build logs, or NDJSON logs), wrap them with `slim-ctx`:

```bash
slim-ctx -- pytest -v
slim-ctx -- cargo test
slim-ctx -- git log -n 40
slim-ctx -- git diff
```

Or pipe directly:

```bash
docker logs api --tail 500 | slim-ctx
```

Pass `--raw` whenever you need the uncompressed output verbatim (for example, to inspect a passing test's printed stdout).
