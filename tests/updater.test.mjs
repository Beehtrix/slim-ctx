import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compressOutput } from '../src/compressor.js';
import { checkForUpdate, findSlimCtxNpxDirs, performUpdate } from '../src/updater.js';

function withTempEnv(fn) {
  const root = mkdtempSync(join(tmpdir(), 'slim-ctx-upd-'));
  const prevStats = process.env.SLIM_CTX_STATS_PATH;
  const prevUpdate = process.env.SLIM_CTX_UPDATE_PATH;
  process.env.SLIM_CTX_STATS_PATH = join(root, 'stats.json');
  process.env.SLIM_CTX_UPDATE_PATH = join(root, 'update.json');
  return Promise.resolve()
    .then(() => fn(root))
    .finally(() => {
      if (prevStats === undefined) delete process.env.SLIM_CTX_STATS_PATH;
      else process.env.SLIM_CTX_STATS_PATH = prevStats;
      if (prevUpdate === undefined) delete process.env.SLIM_CTX_UPDATE_PATH;
      else process.env.SLIM_CTX_UPDATE_PATH = prevUpdate;
      rmSync(root, { recursive: true, force: true });
    });
}

test('findSlimCtxNpxDirs only matches slim-ctx cache folders', () =>
  withTempEnv((root) => {
    const npxRoot = join(root, '_npx');
    const slimDir = join(npxRoot, 'aaa111', 'node_modules', 'slim-ctx');
    const otherDir = join(npxRoot, 'bbb222', 'node_modules', 'other-tool');
    mkdirSync(slimDir, { recursive: true });
    mkdirSync(otherDir, { recursive: true });
    writeFileSync(join(slimDir, 'package.json'), JSON.stringify({ name: 'slim-ctx', version: '1.0.0' }));
    writeFileSync(join(otherDir, 'package.json'), JSON.stringify({ name: 'other-tool', version: '2.0.0' }));

    const matches = findSlimCtxNpxDirs(npxRoot);
    assert.deepEqual(matches, [join(npxRoot, 'aaa111')]);
  }));

test('checkForUpdate detects update, caches result, and performUpdate clears only slim-ctx cache', () =>
  withTempEnv(async (root) => {
    const fakePkgRoot = join(root, '_npx', 'hash1', 'node_modules', 'slim-ctx');
    mkdirSync(fakePkgRoot, { recursive: true });
    writeFileSync(join(fakePkgRoot, 'package.json'), JSON.stringify({ name: 'slim-ctx', version: '1.0.0' }));
    const otherCache = join(root, '_npx', 'hash2', 'node_modules', 'other');
    mkdirSync(otherCache, { recursive: true });
    writeFileSync(join(otherCache, 'package.json'), JSON.stringify({ name: 'other' }));

    let fetches = 0;
    const fakeFetch = async () => {
      fetches += 1;
      return {
        ok: true,
        json: async () => ({
          sha: 'abcdef1234567890abcdef1234567890abcdef12',
          commit: {
            message: 'feat: shiny update\n\nmore detail',
            committer: { date: '2026-12-26T12:00:00Z' },
          },
        }),
      };
    };

    const first = await checkForUpdate({ force: true, fetchImpl: fakeFetch, pkgRoot: fakePkgRoot });
    assert.equal(first.ok, true);
    assert.equal(first.remoteShortSha, 'abcdef1');
    assert.equal(fetches, 1);

    const cached = await checkForUpdate({ force: false, fetchImpl: fakeFetch, pkgRoot: fakePkgRoot });
    assert.equal(cached.cached, true);
    assert.equal(fetches, 1);

    const upd = await performUpdate({
      fetchImpl: fakeFetch,
      npxRoot: join(root, '_npx'),
      pkgRoot: fakePkgRoot,
      allowGitPull: false,
    });
    assert.equal(upd.ok, true);
    assert.equal(upd.mode, 'npx');
    assert.equal(existsSync(join(root, '_npx', 'hash1')), false);
    assert.equal(existsSync(join(root, '_npx', 'hash2')), true);
  }));

test('compressOutput works without Node Buffer global (browser-safe)', () => {
  const savedBuffer = globalThis.Buffer;
  try {
    Object.defineProperty(globalThis, 'Buffer', { value: undefined, configurable: true, writable: true });
    const res = compressOutput(`${'info ok\n'.repeat(20)}ERROR: boom`);
    assert.match(res.output, /ERROR: boom/);
    assert.ok(res.stats.rawBytes > res.stats.slimBytes);
  } finally {
    Object.defineProperty(globalThis, 'Buffer', { value: savedBuffer, configurable: true, writable: true });
  }
});
