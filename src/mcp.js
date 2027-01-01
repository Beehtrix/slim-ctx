/**
 * Zero-dependency stdio MCP server exposing `run_slim` and `compress_text`
 * so Claude Code, Cursor, VS Code, and other MCP hosts can keep tool output lean.
 */

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import readline from 'node:readline';
import { compressOutput, formatStatsLine, isValidTokenBudget } from './compressor.js';
import { runCommand } from './runner.js';
import { formatStatsReport, loadStats, recordRun } from './stats.js';

const FORMATS = ['auto', 'pytest', 'cargo-test', 'js-test', 'go-test', 'lint', 'unity-dotnet', 'roblox', 'git-diff', 'git-log', 'git-status', 'search', 'snapshot', 'build', 'docker-build', 'gh-actions', 'json-lines', 'generic'];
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

function readTailFile(filePath, tailLines, maxBytes = MAX_RAW_BYTES) {
  const fd = openSync(filePath, 'r');
  try {
    const { size } = fstatSync(fd);
    const readLen = Math.min(size, maxBytes);
    const start = Math.max(0, size - readLen);
    const buf = Buffer.allocUnsafe(readLen);
    let offset = 0;
    while (offset < readLen) {
      const n = readSync(fd, buf, offset, readLen - offset, start + offset);
      if (n <= 0) break;
      offset += n;
    }
    let text = buf.subarray(0, offset).toString('utf8');
    if (start > 0) {
      // Drop a potentially split leading line when seeking into the middle of a file.
      const nl = text.indexOf('\n');
      if (nl !== -1) text = text.slice(nl + 1);
    }
    const lines = text.split(/\r?\n/);
    return lines.length > tailLines ? lines.slice(-tailLines).join('\n') : text;
  } finally {
    closeSync(fd);
  }
}

function expandHint(res, rawId) {
  if (!rawId || res.compressedLines >= res.rawLines) return '';
  return ` · raw: ${rawId} (use expand_output to inspect)`;
}

const TOKEN_BUDGET = {
  type: 'integer',
  minimum: 1,
  description: 'Soft token cap for the compressed body. Diagnostics and summaries may exceed it.',
};

const TOOLS = [
  {
    name: 'run_slim',
    description:
      'Run a shell command and return compressed output (removes ANSI, progress bars, duplicate passing test lines) while preserving every error, warning, file path, line number, and summary.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to run (e.g. "npm test", "pytest", "git log -n 30").' },
        cwd: { type: 'string', description: 'Optional working directory.' },
        format: {
          type: 'string',
          enum: FORMATS,
          description: 'Optional output format override (defaults to auto).',
        },
        maxLines: { type: 'number', description: 'Soft cap for generic fallback compression (default 120).' },
        maxTokens: TOKEN_BUDGET,
        timeoutMs: { type: 'integer', minimum: 1, description: 'Optional command timeout in milliseconds (default 120000).' },
      },
      required: ['command'],
    },
  },
  {
    name: 'compress_text',
    description: 'Compress already-captured command output, logs, diffs, or stack traces without running a command.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Raw text or log output to compress.' },
        format: {
          type: 'string',
          enum: FORMATS,
        },
        maxLines: { type: 'number' },
        maxTokens: TOKEN_BUDGET,
      },
      required: ['text'],
    },
  },
  {
    name: 'compress_file',
    description:
      'Read and compress a log or output file on disk (e.g. Unity Editor.log, %LOCALAPPDATA%\\Roblox\\logs\\*.log, CI/crash logs) without loading the raw file into context.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the log or text file to compress.' },
        tailLines: { type: 'number', description: 'Optional number of trailing lines to read (default 4000).' },
        format: { type: 'string', enum: FORMATS },
        maxLines: { type: 'number' },
        maxTokens: TOKEN_BUDGET,
      },
      required: ['path'],
    },
  },
  {
    name: 'expand_output',
    description:
      'Inspect omitted lines from a recent slim-ctx run (in-memory ring buffer of the last 5 runs) by searching or slicing a line range without re-running the command.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Optional raw run id (e.g. "run-1"); defaults to the most recent run.' },
        query: { type: 'string', description: 'Optional case-insensitive text search across raw lines (returns matches with 2 lines of context).' },
        startLine: { type: 'number', description: 'Optional 1-based start line for slicing raw output.' },
        endLine: { type: 'number', description: 'Optional 1-based end line (max 200 lines returned per call).' },
      },
    },
  },
  {
    name: 'get_savings',
    description: 'Show local lifetime token savings recorded by slim-ctx (no telemetry).',
    inputSchema: {
      type: 'object',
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
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }

  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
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
      const res = compressOutput(run.output, options);
      const rawId = saveRawOutput(run.output, { command: args.command });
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
      const rawText = String(args.text ?? '');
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
        slice = readTailFile(args.path, tailLines);
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: { isError: true, content: [{ type: 'text', text: `Could not read file: ${err.message}` }] },
        };
      }
      const res = compressOutput(slice, options);
      const rawId = saveRawOutput(slice, { path: args.path });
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
      const targetId = args.id || ids[ids.length - 1];
      const entry = targetId ? rawHistory.get(targetId) : null;
      if (!entry) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: ids.length ? `Unknown raw run id "${args.id}". Available: ${ids.join(', ')}` : 'No recent runs buffered yet.' }],
          },
        };
      }
      const lines = entry.text.split(/\r?\n/);
      if (args.query && typeof args.query === 'string') {
        const needle = args.query.toLowerCase();
        const keep = new Set();
        for (let i = 0; i < lines.length; i += 1) {
          if (lines[i].toLowerCase().includes(needle)) {
            for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 2); j += 1) keep.add(j);
          }
        }
        const sorted = [...keep].sort((a, b) => a - b);
        if (!sorted.length) {
          return {
            jsonrpc: '2.0',
            id,
            result: { content: [{ type: 'text', text: `[${targetId} · ${lines.length} raw lines] No matches for "${args.query}".` }] },
          };
        }
        const capped = sorted.slice(0, MAX_EXPAND_LINES);
        const body = capped.map((i) => `${i + 1}: ${lines[i]}`).join('\n');
        const note = sorted.length > capped.length ? `\n... (${sorted.length - capped.length} more matching lines truncated)` : '';
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: `[${targetId} · ${sorted.length} line(s) matched "${args.query}"]\n${body}${note}` }] },
        };
      }
      const start = Number.isFinite(args.startLine) && args.startLine > 0 ? Math.floor(args.startLine) : 1;
      const requestedEnd = Number.isFinite(args.endLine) && args.endLine >= start ? Math.floor(args.endLine) : Math.min(lines.length, start + MAX_EXPAND_LINES - 1);
      const end = Math.min(lines.length, requestedEnd, start + MAX_EXPAND_LINES - 1);
      const body = lines.slice(start - 1, end).map((line, idx) => `${start + idx}: ${line}`).join('\n');
      const truncatedNote = entry.truncated ? ' (buffer capped to trailing 2 MB)' : '';
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: `[${targetId} · lines ${start}-${end} of ${lines.length}${truncatedNote}]\n${body}` }] },
      };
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
