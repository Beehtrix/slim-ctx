/**
 * Zero-dependency stdio MCP server exposing `run_slim` and `compress_text`
 * so Claude Code, Cursor, VS Code, and other MCP hosts can keep tool output lean.
 */

import readline from 'node:readline';
import { compressOutput, formatStatsLine } from './compressor.js';
import { runCommand } from './runner.js';
import { recordRun } from './stats.js';

const FORMATS = ['auto', 'pytest', 'cargo-test', 'js-test', 'go-test', 'lint', 'unity-dotnet', 'git-diff', 'git-log', 'git-status', 'search', 'snapshot', 'build', 'json-lines', 'generic'];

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
      },
      required: ['text'],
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
        serverInfo: { name: 'slim-ctx', version: '1.1.0' },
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

    if (name === 'run_slim') {
      if (!args.command || typeof args.command !== 'string') {
        return {
          jsonrpc: '2.0',
          id,
          result: { isError: true, content: [{ type: 'text', text: 'Missing required "command" string.' }] },
        };
      }
      const run = await runCommand([args.command], { cwd: args.cwd });
      const res = compressOutput(run.output, { format: args.format, maxLines: args.maxLines });
      recordRun(res);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: run.exitCode !== 0,
          content: [{ type: 'text', text: `${formatStatsLine(res, run.exitCode)}\n\n${res.output}` }],
        },
      };
    }

    if (name === 'compress_text') {
      const res = compressOutput(String(args.text ?? ''), { format: args.format, maxLines: args.maxLines });
      recordRun(res);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `${formatStatsLine(res)}\n\n${res.output}` }],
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
