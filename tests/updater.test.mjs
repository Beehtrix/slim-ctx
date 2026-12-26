import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDashboardServer } from '../src/dashboard.js';
import { loadStats, recordRun } from '../src/stats.js';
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

    // Cached second call avoids network hit
    const cached = await checkForUpdate({ force: false, fetchImpl: fakeFetch, pkgRoot: fakePkgRoot });
    assert.equal(cached.cached, true);
    assert.equal(fetches, 1);

    // performUpdate removes hash1 (slim-ctx) and leaves hash2 (other) intact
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

test('dashboard server enforces CSRF token and handles state, compress, update, and reset APIs', () =>
  withTempEnv(async () => {
    recordRun({ format: 'pytest', stats: { rawTokens: 500, slimTokens: 60 } });
    const { server, csrfToken } = createDashboardServer({
      updateChecker: async () => ({
        ok: true,
        localVersion: '1.0.0',
        localShortSha: '1111111',
        remoteShortSha: '2222222',
        remoteMessage: 'fix: test update',
        updateAvailable: true,
      }),
      updater: async () => ({ ok: true, mode: 'npx', message: 'Updated!' }),
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    try {
      const htmlRes = await fetch(`${base}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /slim-ctx/);

      const stateRes = await fetch(`${base}/api/state`);
      const state = await stateRes.json();
      assert.equal(state.stats.totalRuns, 1);
      assert.equal(state.stats.recentRuns.length, 1);

      // POST without CSRF token must be rejected
      const blocked = await fetch(`${base}/api/reset`, { method: 'POST' });
      assert.equal(blocked.status, 403);

      // Live compress preview does NOT mutate saved stats
      const pgRes = await fetch(`${base}/api/compress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Slim-Ctx-Token': csrfToken },
        body: JSON.stringify({ text: `${'ok\n'.repeat(25)}ERROR: boom` }),
      });
      const pg = await pgRes.json();
      assert.match(pg.output, /ERROR: boom/);
      assert.equal(loadStats().totalRuns, 1);

      const chk = await (
        await fetch(`${base}/api/update/check`, { method: 'POST', headers: { 'X-Slim-Ctx-Token': csrfToken } })
      ).json();
      assert.equal(chk.updateAvailable, true);

      const upd = await (
        await fetch(`${base}/api/update`, { method: 'POST', headers: { 'X-Slim-Ctx-Token': csrfToken } })
      ).json();
      assert.equal(upd.ok, true);

      await fetch(`${base}/api/reset`, { method: 'POST', headers: { 'X-Slim-Ctx-Token': csrfToken } });
      assert.equal(loadStats().totalRuns, 0);
    } finally {
      server.close();
    }
  }));
