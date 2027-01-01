import { spawn } from 'node:child_process';

/** Quote one argument so cmd.exe keeps spaces and special characters intact. */
function quoteWindowsArg(arg) {
  if (arg === '') return '""';
  if (!/[\s"&|<>^()%!]/.test(arg)) return arg;
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

/**
 * Decide how to hand commandArgs to spawn.
 * A single argument is a shell command string (for example the MCP run_slim
 * tool passes "npm test"). Several arguments are an argv list from the CLI:
 * on POSIX they go straight to the executable so quotes and spaces survive,
 * on Windows they are quoted for cmd.exe.
 */
function buildSpawn(commandArgs) {
  if (commandArgs.length === 1) {
    return { file: commandArgs[0], args: [], shell: true };
  }
  if (process.platform === 'win32') {
    return {
      file: commandArgs.map(quoteWindowsArg).join(' '),
      args: [],
      shell: true,
    };
  }
  return { file: commandArgs[0], args: commandArgs.slice(1), shell: false };
}

/**
 * Executes a command capturing combined stdout + stderr while preserving
 * the exact exit code and enforcing an optional timeout.
 */
export function runCommand(commandArgs, options = {}) {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const cwd = options.cwd ?? process.cwd();
  const plan = buildSpawn(commandArgs);

  return new Promise((resolve) => {
    const chunks = [];
    let timedOut = false;

    const child = spawn(plan.file, plan.args, {
      cwd,
      shell: plan.shell,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });

    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          child.kill('SIGTERM');
          setTimeout(() => child.kill('SIGKILL'), 2000).unref();
        }, timeoutMs)
      : null;

    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      resolve({ output: err.message, exitCode: 1, timedOut: false });
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      const output = Buffer.concat(chunks).toString('utf8');
      resolve({
        output: timedOut ? `${output}\n[slim-ctx] Command timed out after ${timeoutMs}ms` : output,
        exitCode: timedOut ? 124 : (code ?? 0),
        timedOut,
      });
    });
  });
}
