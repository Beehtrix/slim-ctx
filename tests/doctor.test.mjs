import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatDoctorReport, runDoctor } from '../src/doctor.js';

test('doctor reports configured vs ready tools, hook state, and flags stray quote in Windows PATH', () => {
  const root = mkdtempSync(join(tmpdir(), 'slim-ctx-doc-'));
  try {
    const home = join(root, 'home');
    mkdirSync(join(home, '.claude'), { recursive: true });
    mkdirSync(join(home, '.cursor'), { recursive: true });
    writeFileSync(
      join(home, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { 'slim-ctx': { command: 'npx', args: ['-y', 'github:GreatJack12/slim-ctx', '--mcp'] } } }),
    );
    writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: {} }));

    const report = runDoctor({
      envOpts: {
        home,
        cwd: root,
        platform: 'win32',
        env: { PATH: 'C:\\Windows\\System32\\OpenSSH";C:\\Users\\test\\AppData\\Roaming\\npm' },
      },
    });

    assert.equal(report.claudeHook, 'not-enabled');
    assert.equal(report.pathIssues.length, 1);
    assert.match(report.pathIssues[0], /OpenSSH/);

    const cursor = report.tools.find((t) => t.id === 'cursor');
    const claude = report.tools.find((t) => t.id === 'claude-code');
    assert.equal(cursor.status, 'configured');
    assert.equal(claude.status, 'detected-not-added');

    const text = formatDoctorReport(report);
    assert.match(text, /slim-ctx doctor/);
    assert.match(text, /\[ok\].*Cursor/);
    assert.match(text, /\[ready\].*Claude Code/);
    assert.match(text, /\[warn\].*Stray quote in PATH/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
