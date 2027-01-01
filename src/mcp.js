/**
 * Zero-dependency stdio MCP server exposing `run_slim` and `compress_text`
 * so Claude Code, Cursor, VS Code, and other MCP hosts can keep tool output lean.
 */

import readline from 'node:readline';
import { compressOutput, redactSecrets, formatStatsLine, isValidTokenBudget } from './compressor.js';
import { runCommand } from './runner.js';
import { readTailFile } from './tail.js';
import { formatStatsReport, loadStats, recordRun } from './stats.js';
import { expandRaw } from './expand.js';

const FORMATS = ['auto', 'pytest', 'python-traceback', 'cargo-test', 'js-test', 'playwright-test', 'cypress', 'zig', 'elixir', 'curl-verbose', 'go-test', 'lint', 'unity-dotnet', 'roblox', 'git-diff', 'git-log', 'git-status', 'git-transfer', 'search', 'snapshot', 'build', 'docker-build', 'gh-actions', 'bazel', 'bundler', 'load-test', 'dbt', 'terraform', 'security-scan', 'json-lines', 'generic'];
const MAX_RAW_ENTRIES = 5;
const MAX_RAW_BYTES = 2 * 1024 * 1024;
const MAX_EXPAND_LINES = 200;

const rawHistory = new Map();
let rawCounter = 0;

function saveRawOutput(rawText, meta = {}) {
  rawCounter += 1;
  const id = `run-${rawCounter}`;
  const text = String(rawText ?? '');
  const capped = text.length > MAX_RAW_BYTES ? text.slice(-MAX_RAW_BYTES) : text;
  rawHistory.set(id, { text: capped, truncated: text.length > MAX_RAW_BYTES, meta });
  while (rawHistory.size > MAX_RAW_ENTRIES) {
    const oldest = rawHistory.keys().next().value;
    rawHistory.delete(oldest);
  }
  return id;
}

function expandHint(res, rawId) {
  if (!rawId || res.compressedLines >= res.rawLines) return '';
  return ` · raw: ${rawId} (use expand_output to inspect)`;
}

const FORMAT_OPT = {
  type: 'string',
  enum: FORMATS,
  description: 'Optional output format override (defaults to auto-detection).',
};

const REDACT_OPT = {
  type: 'boolean',
  description: 'Mask common credentials before compression and history storage (default false).',
};

const MAX_LINES_OPT = {
  type: 'integer',
  minimum: 1,
  description: 'Soft line cap for generic fallback compression (default 120).',
};

const TOKEN_BUDGET = {
  type: 'integer',
  minimum: 1,
  description: 'Soft token cap for the compressed body. Diagnostics and summaries may exceed it.',
};

const runDisabled = process.env.SLIM_CTX_DISABLE_RUN === '1';
const TOOLS = [
  {
    name: 'run_slim',
    title: 'Run Command (Compressed)',
    description:
      'Run a shell command and return compressed output (removes ANSI, progress bars, duplicate passing test lines) while preserving every error, warning, file path, line number, and summary.',
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        command: { type: 'string', description: 'Shell command to run (e.g. "npm test", "pytest", "git log -n 30").' },
        cwd: { type: 'string', description: 'Optional working directory in which to run the command.' },
        format: FORMAT_OPT,
        redact: REDACT_OPT,
        maxLines: MAX_LINES_OPT,
        maxTokens: TOKEN_BUDGET,
        timeoutMs: { type: 'integer', minimum: 1, description: 'Optional command timeout in milliseconds (default 120000).' },
      },
      required: ['command'],
    },
  },
  {
    name: 'compress_text',
    title: 'Compress Text',
    description: 'Compress already-captured command output, logs, diffs, or stack traces without running a command.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: { type: 'string', description: 'Raw text, log output, diff, or stack trace to compress.' },
        format: FORMAT_OPT,
        redact: REDACT_OPT,
        maxLines: MAX_LINES_OPT,
        maxTokens: TOKEN_BUDGET,
      },
      required: ['text'],
    },
  },
  {
    name: 'compress_file',
    title: 'Compress Log File',
    description:
      'Read and compress a log or output file on disk (e.g. Unity Editor.log, %LOCALAPPDATA%\\Roblox\\logs\\*.log, CI/crash logs) without loading the raw file into context.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', description: 'Path to the log or text file to compress.' },
        tailLines: { type: 'integer', minimum: 1, description: 'Optional number of trailing lines to read (default 4000).' },
        format: FORMAT_OPT,
        redact: REDACT_OPT,
        maxLines: MAX_LINES_OPT,
        maxTokens: TOKEN_BUDGET,
      },
      required: ['path'],
    },
  },
  {
    name: 'expand_output',
    title: 'Expand Buffered Output',
    description:
      'Inspect omitted lines from a recent slim-ctx run (in-memory ring buffer of the last 5 runs) by searching or slicing a line range without re-running the command.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'string', description: 'Optional raw run id (e.g. "run-1"); defaults to the most recent run.' },
        query: { type: 'string', description: 'Optional case-insensitive text search across raw lines (defaults to 2 lines of context; override with context).' },
        startLine: { type: 'integer', minimum: 1, description: 'Optional 1-based start line for slicing raw output.' },
        endLine: { type: 'integer', minimum: 1, description: 'Optional 1-based end line (max 200 lines returned per call).' },
        context: { type: 'integer', minimum: 0, maximum: 20, description: 'Optional context lines around query matches (default 2).' },
        regex: { type: 'boolean', description: 'Treat query as a case-insensitive regular expression.' },
        listRuns: { type: 'boolean', description: 'List the buffered run ids with line counts, sizes and labels instead of expanding one; raw text is not returned.' },
      },
    },
  },
  {
    name: 'get_savings',
    title: 'Get Token Savings',
    description: 'Show local lifetime token savings recorded by slim-ctx (no telemetry).',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

export async function handleRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'slim-ctx', version: '1.3.0' },
      },
    };
  }

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'tools/list') {
    const tools = runDisabled ? TOOLS.filter((tool) => tool.name !== 'run_slim') : TOOLS;
    return { jsonrpc: '2.0', id, result: { tools } };
  }

  if (method === 'tools/call') {
    const name = params?.name;
    if (runDisabled && name === 'run_slim') {
      return {
        jsonrpc: '2.0', id,
        result: { isError: true, content: [{ type: 'text', text: 'run_slim is disabled by SLIM_CTX_DISABLE_RUN=1.' }] },
      };
    }
    const args = params?.arguments || {};
    const protect = args.redact === true ? redactSecrets : (text) => text;
    const options = { format: args.format, maxLines: args.maxLines, maxTokens: args.maxTokens };
    if (['run_slim', 'compress_text', 'compress_file'].includes(name) &&
        args.maxTokens !== undefined && !isValidTokenBudget(args.maxTokens)) {
      return {
        jsonrpc: '2.0', id,
        result: { isError: true, content: [{ type: 'text', text: 'maxTokens must be a positive integer.' }] },
      };
    }

    if (name === 'run_slim' && args.timeoutMs !== undefined && !isValidTokenBudget(args.timeoutMs)) {
      return {
        jsonrpc: '2.0', id,
        result: { isError: true, content: [{ type: 'text', text: 'timeoutMs must be a positive integer.' }] },
      };
    }

    if (name === 'run_slim') {
      if (!args.command || typeof args.command !== 'string') {
        return {
          jsonrpc: '2.0',
          id,
          result: { isError: true, content: [{ type: 'text', text: 'Missing required "command" string.' }] },
        };
      }
      const run = await runCommand([args.command], { cwd: args.cwd, timeoutMs: args.timeoutMs });
      const output = protect(run.output);
      const res = compressOutput(output, options);
      const rawId = saveRawOutput(output, { command: protect(args.command) });
      recordRun(res);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: run.exitCode !== 0,
          content: [{ type: 'text', text: `${formatStatsLine(res, run.exitCode)}${expandHint(res, rawId)}\n\n${res.output}` }],
        },
      };
    }

    if (name === 'compress_text') {
      const rawText = protect(String(args.text ?? ''));
      const res = compressOutput(rawText, options);
      const rawId = saveRawOutput(rawText, { format: res.format });
      recordRun(res);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `${formatStatsLine(res)}${expandHint(res, rawId)}\n\n${res.output}` }],
        },
      };
    }

    if (name === 'compress_file') {
      if (!args.path || typeof args.path !== 'string') {
        return {
          jsonrpc: '2.0',
          id,
          result: { isError: true, content: [{ type: 'text', text: 'Missing required "path" string.' }] },
        };
      }
      const tailLines = Number.isFinite(args.tailLines) && args.tailLines > 0 ? Math.floor(args.tailLines) : 4000;
      let slice;
      try {
        slice = protect(readTailFile(args.path, tailLines));
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: { isError: true, content: [{ type: 'text', text: `Could not read file: ${protect(err.message)}` }] },
        };
      }
      const res = compressOutput(slice, options);
      const rawId = saveRawOutput(slice, { path: protect(args.path) });
      recordRun(res);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `${formatStatsLine(res)}${expandHint(res, rawId)}\n\n${res.output}` }],
        },
      };
    }

    if (name === 'expand_output') {
      const ids = [...rawHistory.keys()];
      if (args.listRuns === true) {
        const text = ids.length
          ? ids.map((runId) => {
              const { text: raw, truncated, meta } = rawHistory.get(runId);
              const label = meta.command ?? meta.path ?? (meta.format ? `format ${meta.format}` : 'unlabeled');
              const lines = raw.split('\n').length;
              return `${runId} · ${lines} lines · ${Buffer.byteLength(raw, 'utf8')} bytes${truncated ? ' (capped)' : ''} · ${label}`;
            }).join('\n')
          : 'No recent runs buffered yet.';
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } };
      }
      const targetId = args.id || ids[ids.length - 1];
      const entry = targetId ? rawHistory.get(targetId) : null;
      if (!entry) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: ids.length ? `Unknown raw run id \"${args.id}\". Available: ${ids.join(', ')}` : 'No recent runs buffered yet.' }],
          },
        };
      }
      try {
        let text = expandRaw(entry.text, {
          label: targetId,
          query: args.query,
          startLine: args.startLine,
          endLine: args.endLine,
          context: args.context,
          regex: args.regex === true,
        });
        if (entry.truncated) text += ' (buffer capped to trailing 2 MB)';
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } };
      } catch (error) {
        return {
          jsonrpc: '2.0',
          id,
          result: { isError: true, content: [{ type: 'text', text: error.message }] },
        };
      }
    }

    if (name === 'get_savings') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: formatStatsReport(loadStats()) }],
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unknown tool: ${name}` },
    };
  }

  if (id === undefined) return null;
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

export function startMcpServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    const response = await handleRpcMessage(msg);
    if (response) send(response);
  });
}
