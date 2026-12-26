import { spawn } from 'node:child_process';

/**
 * Executes a shell command capturing combined stdout + stderr while preserving
 * the exact exit code and enforcing an optional timeout.
 */
export function runCommand(commandArgs, options = {}) {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const cwd = options.cwd ?? process.cwd();
  const commandString = commandArgs.join(' ');

  return new Promise((resolve) => {
    const chunks = [];
    let timedOut = false;

    const child = spawn(commandString, {
      cwd,
      shell: true,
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
