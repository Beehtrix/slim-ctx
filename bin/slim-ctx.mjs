#!/usr/bin/env node
import { compressOutput, formatStatsLine } from '../src/compressor.js';
import { runCommand } from '../src/runner.js';
import { startMcpServer } from '../src/mcp.js';

function parseArgs(argv) {
  const opts = {
    format: 'auto',
    maxLines: 120,
    contextLines: 2,
    stats: true,
    json: false,
    raw: false,
    mcp: false,
    help: false,
    command: [],
  };

  let afterDoubleDash = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (afterDoubleDash) {
      opts.command.push(arg);
      continue;
    }
    if (arg === '--') {
      afterDoubleDash = true;
    } else if (arg === '--mcp') {
      opts.mcp = true;
    } else if (arg === '--no-stats') {
      opts.stats = false;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--raw') {
      opts.raw = true;
    } else if ((arg === '-f' || arg === '--format') && argv[i + 1]) {
      opts.format = argv[i + 1];
      i += 1;
    } else if (arg === '--max-lines' && argv[i + 1]) {
      opts.maxLines = Number(argv[i + 1]) || 120;
      i += 1;
    } else if (arg === '--context' && argv[i + 1]) {
      opts.contextLines = Math.max(0, Number(argv[i + 1]) || 2);
      i += 1;
    } else if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else {
      opts.command.push(arg);
    }
  }
  return opts;
}

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve('');
      return;
    }
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function printHelp() {
  console.log(`Usage:
  slim-ctx [options] -- <command>     Run a command and compress its output
  <command> | slim-ctx [options]      Compress piped stdout/stderr
  slim-ctx --mcp                      Start zero-dep stdio MCP server

Options:
  -f, --format <fmt>   auto | pytest | cargo-test | js-test | git-diff | git-log | build | json-lines | generic
  --max-lines <n>      Soft line cap for generic fallback (default: 120)
  --context <n>        Unchanged lines kept around git diff hunks (default: 2)
  --no-stats           Omit the token-savings header line
  --json               Output structured JSON { format, output, stats }
  --raw                Disable compression (pass output straight through)
  -h, --help           Show this help`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }
  if (opts.mcp) {
    startMcpServer();
    return;
  }

  let rawOutput = '';
  let exitCode = null;

  if (opts.command.length > 0) {
    const run = await runCommand(opts.command);
    rawOutput = run.output;
    exitCode = run.exitCode;
  } else {
    rawOutput = await readStdin();
    if (!rawOutput) {
      printHelp();
      process.exit(1);
    }
  }

  if (opts.raw) {
    process.stdout.write(rawOutput);
    process.exit(exitCode ?? 0);
  }

  const result = compressOutput(rawOutput, {
    format: opts.format,
    maxLines: opts.maxLines,
    contextLines: opts.contextLines,
  });

  if (opts.json) {
    console.log(JSON.stringify({ ...result, exitCode }, null, 2));
  } else {
    if (opts.stats) {
      console.log(formatStatsLine(result, exitCode));
    }
    if (result.output) {
      console.log(result.output);
    }
  }

  process.exit(exitCode ?? 0);
}

main().catch((err) => {
  console.error(`slim-ctx: ${err.message}`);
  process.exit(1);
});
