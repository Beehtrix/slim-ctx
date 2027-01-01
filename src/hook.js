/**
 * Claude Code PreToolUse hook helper.
 *
 * Automatically wraps noisy single shell commands with `slim-ctx -- <cmd>`
 * while skipping pipes, redirections, chaining, watch/follow modes, and
 * anything already wrapped. Never fails or blocks a tool call on bad input.
 */

const NOISY_COMMAND_RE =
  /^(?:(?:pytest|python(?:3)?\s+-m\s+pytest|uv\s+run\s+(?:pytest|ruff|mypy)|cargo\s+(?:test|build|check|clippy)|go\s+(?:test|build|vet)|npm\s+(?:test|ci|install|i|run\s+(?:test|build|lint|typecheck))|pnpm\s+(?:test|install|build|lint)|yarn\s+(?:test|install|build|lint)|bun\s+test|deno\s+test|vitest|jest|mocha|(?:npx\s+)?(?:playwright\s+test|cypress\s+run)(?=\s|$)|bazel\s+(?:build|test)(?=\s|$)|zig\s+(?:build|test)(?=\s|$)|mix\s+(?:compile|test)(?=\s|$)|curl\s+(?:-v|--verbose)(?=\s|$)|eslint|ruff|mypy|flake8|tsc|dotnet\s+(?:build|test|restore)|docker\s+logs|git\s+(?:log|diff|status)|pip(?:3)?\s+install|uv\s+(?:sync|pip\s+install))\b|(?:rg|grep\s+-r)\s+)/i;

const UNSAFE_SHELL_RE = /[|><;&`\r\n]|\$\(/;
const INTERACTIVE_OR_STREAM_RE = /(?:^|\s)(?:--watch(?:=\S+)?|--watchAll|--headed|--debug|-w|--follow|-f|-it|--interactive|--ui|--open|--stat|--oneline|--name-only)(?:\s|$)/;

/**
 * Returns a rewritten command string wrapped with `slim-ctx --`, or `null`
 * if the command should run untouched.
 */
export function rewriteCommandForHook(command, { bin = 'slim-ctx' } = {}) {
  const raw = String(command ?? '').trim();
  if (!raw) return null;
  if (/^(?:slim-ctx|npx\s+(?:-y\s+)?github:GreatJack12\/slim-ctx)\b/i.test(raw)) return null;
  if (UNSAFE_SHELL_RE.test(raw)) return null;
  if (INTERACTIVE_OR_STREAM_RE.test(raw)) return null;
  if (!NOISY_COMMAND_RE.test(raw)) return null;

  return `${bin} -- ${raw}`;
}

/**
 * Handles Claude Code PreToolUse hook JSON payload.
 * Returns a JSON-serializable response object, or `null` to leave untouched.
 */
export function handlePreToolUseHook(payload, { bin = 'slim-ctx' } = {}) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.tool_name !== 'Bash') return null;
  const toolInput = payload.tool_input;
  if (!toolInput || typeof toolInput !== 'object' || typeof toolInput.command !== 'string') {
    return null;
  }

  const rewritten = rewriteCommandForHook(toolInput.command, { bin });
  if (!rewritten) return null;

  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      updatedInput: {
        ...toolInput,
        command: rewritten,
      },
    },
  };
}
