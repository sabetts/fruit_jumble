import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStaticServer } from '../../tools/serve.mjs';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function runCli(args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, args, { cwd: ROOT, ...options });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code || 1, stdout: error.stdout || '', stderr: error.stderr || '', message: error.message || '' };
  }
}

async function withServer(options, fn) {
  const server = createStaticServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('serve.mjs serves only the built game and health endpoint', async () => {
  await withServer({}, async (base) => {
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.equal(home.headers.get('cache-control'), 'no-store');
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    const html = await home.text();
    assert.match(html, /<title>Fruit Jumble<\/title>/);
    assert.match(html, /<canvas id="game"/);

    const withQuery = await fetch(base + '/index.html?debug=1');
    assert.equal(withQuery.status, 200);

    const health = await fetch(base + '/health');
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true, game: 'fruit-jumble' });

    const missing = await fetch(base + '/src/js/engine.js');
    assert.equal(missing.status, 404, 'source files are not exposed by the game server');
    const traversal = await fetch(base + '/..%2Fpackage.json');
    assert.equal(traversal.status, 404);

    const post = await fetch(base + '/', { method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD');
  });
});

test('serve.mjs handles HEAD requests with the same headers and no body', async () => {
  await withServer({}, async (base) => {
    const head = await fetch(base + '/', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.match(head.headers.get('content-type'), /text\/html/);
    assert.ok(Number(head.headers.get('content-length')) > 1000);
    assert.equal(await head.text(), '');

    const healthHead = await fetch(base + '/health', { method: 'HEAD' });
    assert.equal(healthHead.status, 200);
    assert.equal(await healthHead.text(), '');
    assert.ok(Number(healthHead.headers.get('content-length')) > 0);
  });
});

test('serve.mjs hides internal errors and returns a generic 500 when index.html is unavailable', async () => {
  const errors = [];
  await withServer({ indexPath: '/definitely/not/here/index.html', onError: (error) => errors.push(error) }, async (base) => {
    const response = await fetch(base + '/');
    assert.equal(response.status, 500);
    const text = await response.text();
    assert.equal(text, 'Server error');
    assert.ok(!text.includes('/definitely/not/here'), 'path details are not leaked to clients');
    assert.equal(errors.length, 1);
    assert.match(String(errors[0] && errors[0].code), /ENOENT/);
  });

  await withServer({ indexPath: '/definitely/not/here/index.html', onError: () => {} }, async (base) => {
    const health = await fetch(base + '/health');
    assert.equal(health.status, 200, '/health still works without index.html');
  });
});

test('serve CLI validates options and missing values', async () => {
  const help = await runCli(['tools/serve.mjs', '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Usage: node tools\/serve\.mjs/);
  for (const args of [
    ['tools/serve.mjs', '--port'],
    ['tools/serve.mjs', '--port', 'abc'],
    ['tools/serve.mjs', '--port', '70000'],
    ['tools/serve.mjs', '--host'],
    ['tools/serve.mjs', '--bogus']
  ]) {
    const result = await runCli(args);
    assert.notEqual(result.code, 0, args.join(' '));
    assert.match(result.stderr, /serve:/, args.join(' '));
  }
});

test('simulate CLI runs real seeded games, rejects bad input and produces deterministic JSON', async () => {
  const help = await runCli(['tools/simulate.mjs', '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Fruit Jumble simulator/);
  assert.match(help.stdout, /Usage: node tools\/simulate\.mjs/);
  const ok = await runCli(['tools/simulate.mjs', '--games', '1', '--seed', 'unit']);
  assert.equal(ok.code, 0, ok.stderr);
  assert.match(ok.stdout, /games 1 .*finished 1\/1 .*failures 0/);
  assert.match(ok.stdout, /top tier histogram:/);
  assert.match(ok.stdout, /batches\s+min/);
  assert.match(ok.stdout, /endings\s+(overfill:\d+(\s+boss:\d+)?|boss:\d+)/);

  for (const args of [
    ['tools/simulate.mjs', '--games', '0'],
    ['tools/simulate.mjs', '--games', 'abc'],
    ['tools/simulate.mjs', '--games', '1', '--seed'],
    ['tools/simulate.mjs', '--games', '1', '--max-time', '-5'],
    ['tools/simulate.mjs', '--games', '1', '--max-time', 'abc'],
    ['tools/simulate.mjs', '--games', '1', '--max-time'],
    ['tools/simulate.mjs', '--nope']
  ]) {
    const bad = await runCli(args);
    assert.notEqual(bad.code, 0, args.join(' '));
    assert.match(bad.stderr, /simulate:/, args.join(' '));
  }

  const a = await runCli(['tools/simulate.mjs', '--games', '1', '--seed', 'json-same', '--json']);
  const b = await runCli(['tools/simulate.mjs', '--games', '1', '--seed', 'json-same', '--json']);
  assert.equal(a.code, 0, a.stderr);
  assert.equal(a.stdout, b.stdout, 'JSON output is deterministic (no wall-clock field)');
  const parsed = JSON.parse(a.stdout);
  assert.equal(parsed.aggregate.games, 1);
  assert.equal(parsed.aggregate.failures, 0);
  assert.equal(parsed.aggregate.elapsedMs, undefined);
  assert.equal(parsed.games[0].seed, 'json-same-0');
  assert.ok(['overfill', 'boss'].includes(parsed.games[0].overReason));
  assert.equal(parsed.aggregate.endingHistogram[parsed.games[0].overReason], 1);
  assert.equal(Object.values(parsed.aggregate.endingHistogram).reduce((a, b) => a + b, 0), 1);
});

test('replay CLI verifies the committed fixture and rejects malformed fixtures/options', async () => {
  const help = await runCli(['tools/replay.mjs', '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Fruit Jumble replay tool/);
  assert.doesNotMatch(help.stdout, /--bot-seed/);
  const pass = await runCli(['tools/replay.mjs', '--fixture', 'tests/fixtures/smoke-replay.json']);
  assert.equal(pass.code, 0, pass.stderr);
  assert.match(pass.stdout, /replay: PASS tests\/fixtures\/smoke-replay\.json/);
  assert.match(pass.stdout, /result: over\b/);
  assert.match(pass.stdout, /stateHash=cyrb53:/);
  assert.match(pass.stdout, /end=(overfill|boss)/);

  const dir = await mkdtemp(path.join(os.tmpdir(), 'fruit-jumble-test-'));
  try {
    const hollow = path.join(dir, 'hollow.json');
    await writeFile(hollow, '{}\n');
    const hollowRun = await runCli(['tools/replay.mjs', '--fixture', hollow]);
    assert.notEqual(hollowRun.code, 0);
    assert.match(hollowRun.stderr, /replay: FAIL/);
    assert.match(hollowRun.stderr, /schema: version must be 1/);

    const out = path.join(dir, 'never-written.json');
    const badWrite = await runCli(['tools/replay.mjs', '--write-fixture', out, '--seed', 'bad', '--max-time', '-5']);
    assert.notEqual(badWrite.code, 0);
    assert.match(badWrite.stderr, /maxTime must be|--max-time must be/);
    await assert.rejects(access(out), /ENOENT/);

    const tooShort = await runCli(['tools/replay.mjs', '--write-fixture', out, '--seed', 'bad', '--max-time', '0.5']);
    assert.notEqual(tooShort.code, 0);
    assert.match(tooShort.stderr, /did not finish/);
    await assert.rejects(access(out), /ENOENT/);

    for (const args of [
      ['tools/replay.mjs', '--seed'],
      ['tools/replay.mjs', '--seed', 'x', '--max-time', 'abc'],
      ['tools/replay.mjs', '--fixture'],
      ['tools/replay.mjs', '--write-fixture'],
      ['tools/replay.mjs', '--seed', 'x', '--max-time', '0.5'],
      ['tools/replay.mjs', '--bogus']
    ]) {
      const bad = await runCli(args);
      assert.notEqual(bad.code, 0, args.join(' '));
      assert.ok(/replay:|did not finish/.test(bad.stderr), `${args.join(' ')} -> ${bad.stderr}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('probe CLI prints help, validates options and diagnoses a short run', async () => {
  const help = await runCli(['tools/probe.mjs', '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Fruit Jumble diagnostic probe/);
  assert.match(help.stdout, /--seed/);

  for (const args of [
    ['tools/probe.mjs', '--seed'],
    ['tools/probe.mjs', '--seed', ''],
    ['tools/probe.mjs', '--max-time', '-5'],
    ['tools/probe.mjs', '--max-time', 'abc'],
    ['tools/probe.mjs', '--nope']
  ]) {
    const bad = await runCli(args);
    assert.notEqual(bad.code, 0, args.join(' '));
    assert.match(bad.stderr, /probe:|--seed must not be empty|--max-time must be|Unknown|unknown/, args.join(' '));
  }

  const tooShort = await runCli(['tools/probe.mjs', '--seed', 'unit-probe', '--max-time', '0.5']);
  assert.notEqual(tooShort.code, 0, 'unfinished probe exits non-zero');
  assert.match(tooShort.stdout, /probe unit-probe: playing/);
  assert.match(tooShort.stdout, /bossRemaining=\d+/);
  assert.match(tooShort.stdout, /did not finish/);

  const json = await runCli(['tools/probe.mjs', '--seed', 'unit-probe', '--max-time', '1', '--json']);
  const jsonAgain = await runCli(['tools/probe.mjs', '--seed', 'unit-probe', '--max-time', '1', '--json']);
  assert.equal(json.stdout, jsonAgain.stdout, 'probe JSON is deterministic');
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.seed, 'unit-probe');
  assert.equal(parsed.bot, 'tumble-v3');
  assert.equal(parsed.summary.status, 'playing');
  assert.equal(parsed.summary.bossRemaining, 0);
  assert.ok(Array.isArray(parsed.problems));
});
