# Security Policy

## Supported Versions

Only the latest release on `main` receives security fixes:

| Version | Supported |
| ------- | --------- |
| `1.3.x` (`main`) | Yes |
| `< 1.3.0` | No |

## Reporting a Vulnerability

Please do **not** open a public issue for security vulnerabilities.

Instead, submit a private report via GitHub Security Advisories:
<https://github.com/GreatJack12/slim-ctx/security/advisories/new>

Include:
- A concise description of the issue and affected file/command (CLI, MCP server, hook, or installer).
- Minimal steps to reproduce.
- What impact you believe it has.

You can expect an initial acknowledgment within a few days and a follow-up once
the report is triaged.

## Scope Notes

- `slim-ctx` runs commands you explicitly pass via `slim-ctx -- <cmd>` or the
  MCP `run_slim` tool. Command execution itself is intended behavior, not a
  vulnerability.
- Unexpected shell injection, escaping bugs in `src/hook.js` or
  `src/runner.js`, path traversal in `compress_file`/`--file`, or unsafe
  config overwrites in `src/installer.js` **are** in scope.
- `slim-ctx` has zero runtime dependencies and does not send telemetry.
  Local aggregate counters live in `~/.slim-ctx/stats.json`, and the last raw
  output buffer (opt out with `SLIM_CTX_NO_SAVE=1`) lives in
  `~/.slim-ctx/last-run.txt`.
