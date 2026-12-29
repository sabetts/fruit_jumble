import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  verifyFixture,
  recordBotRun,
  makeFixture,
  runActions,
  hashState,
  summarize,
  validateFixtureSchema,
  checkStateSanity
} from '../../tools/lib/replay-runner.mjs';
import { engine, CONFIG } from '../../tools/lib/load-engine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIXTURE = path.join(ROOT, 'tests/fixtures/smoke-replay.json');

async function loadFixture() {
  return JSON.parse(await readFile(FIXTURE, 'utf8'));
}

test('smoke replay fixture reproduces the exact final engine state', async () => {
  const fixture = await loadFixture();
  const check = verifyFixture(fixture);
  assert.equal(check.ok, true, JSON.stringify(check.mismatches));
  assert.equal(check.actual.status, 'over');
  assert.equal(check.actual.overReason, fixture.expected.overReason);
  assert.ok(fixture.expected.overReason === 'overfill' || fixture.expected.overReason === 'boss');
  assert.equal(check.actual.stateHash, fixture.expected.stateHash);
  assert.ok(check.actual.score > 100);
  assert.ok(check.actual.merges > 20);
  assert.ok(check.actual.maxTier >= 7);
  assert.ok(check.actual.batches > 10);
  assert.equal(fixture.fixedDt, '1/120');
  assert.ok(fixture.actions.length > 20, 'tilt changes are recorded');
  assert.equal(fixture.actions[0].step, 0);
});

test('a second recording of the fixture seed produces identical actions and hash', async () => {
  const fixture = await loadFixture();
  const run = recordBotRun({ seed: fixture.seed, maxSteps: fixture.maxSteps });
  assert.deepEqual(run.actions, fixture.actions);
  assert.equal(run.steps, fixture.expected.steps);
  assert.equal(hashState(run.state), fixture.expected.stateHash);
});

test('replay verification catches a changed outcome', async () => {
  const fixture = await loadFixture();
  const wrongScore = structuredClone(fixture);
  wrongScore.expected.score += 1;
  const a = verifyFixture(wrongScore);
  assert.equal(a.ok, false);
  assert.deepEqual(a.mismatches.map((m) => m.key), ['score']);

  const movedTilt = structuredClone(fixture);
  const action = movedTilt.actions.find((item) => Math.abs(item.tiltX) <= 0.7);
  assert.ok(action, 'fixture has a tilt action that can be nudged');
  action.tiltX += 0.25;
  const b = verifyFixture(movedTilt);
  assert.equal(b.ok, false);
  assert.ok(b.mismatches.some((m) => m.key === 'stateHash' || m.key === 'score' || m.key === 'steps'));
});

test('fixture builder records a terminating deterministic game', () => {
  const fixture = makeFixture('unit-fixture', { maxTime: 600 });
  assert.equal(fixture.version, 1);
  assert.equal(fixture.seed, 'unit-fixture');
  assert.ok(fixture.actions.length > 10);
  assert.equal(fixture.expected.status, 'over');
  assert.ok(fixture.expected.overReason === 'overfill' || fixture.expected.overReason === 'boss');
  assert.equal(fixture.maxSteps, Math.floor(600 / CONFIG.FIXED_DT));
  const first = runActions(fixture);
  const second = runActions(fixture);
  assert.equal(hashState(first.state), hashState(second.state));
  assert.equal(summarize(first.state).score, fixture.expected.score);
  assert.equal(verifyFixture(fixture).ok, true);
  assert.equal(validateFixtureSchema(fixture).length, 0);
});

test('fixture builder refuses invalid or non-terminating runs', () => {
  assert.throws(() => makeFixture('x', { maxTime: 0 }), /maxTime must be/);
  assert.throws(() => makeFixture('x', { maxTime: -5 }), /maxTime must be/);
  assert.throws(() => makeFixture('x', { maxTime: Number.NaN }), /maxTime must be/);
  assert.throws(() => makeFixture('x', { maxTime: 0.5 }), /did not finish/);
  assert.throws(() => makeFixture('', { maxTime: 600 }), /seed must be/);
  assert.throws(() => recordBotRun({ seed: 'x', maxSteps: 0 }), /maxSteps must be/);
  assert.throws(() => recordBotRun({ seed: 'x', maxSteps: -3 }), /maxSteps must be/);
  assert.throws(() => recordBotRun({ seed: 'x', maxSteps: 1.5 }), /maxSteps must be/);
  assert.throws(() => runActions({}), /invalid fixture/);
});

test('runtime sanity checks catch a transient mid-run corruption even when the final state is clean', () => {
  const run = recordBotRun({
    seed: 'transient-corruption',
    maxSteps: 24,
    onAfterStep(state, step) {
      if (step === 1 && state.bodies[0]) state.bodies[0].x = Number.NaN;
      if (step === 2 && state.bodies[0]) {
        const b = state.bodies[0];
        b.x = 240;
        b.y = 600;
        b.vx = 0;
        b.vy = 0;
        b.angle = 0;
        b.spin = 0;
      }
    }
  });
  assert.ok(run.problems.length > 0, 'mid-run corruption is recorded');
  assert.match(run.problems[0], /step 1: body \d+ has non-finite x/);
  assert.deepEqual(checkStateSanity(run.state), [], 'final state itself is clean again');

  const overSpin = structuredClone(run.state);
  overSpin.bodies = [{ id: 1, tier: 0, x: 240, y: 500, vx: 0, vy: 0, angle: 0, spin: CONFIG.MAX_SPIN + 1, r: 14, mass: 196, age: 0, boss: false }];
  assert.match(checkStateSanity(overSpin)[0], /spin exceeds MAX_SPIN/);

  const outside = structuredClone(run.state);
  outside.bodies = [{ id: 1, tier: 0, x: 240, y: 2, vx: 0, vy: 0, angle: 0, spin: 0, r: 14, mass: 196, age: 0, boss: false }];
  assert.match(checkStateSanity(outside).join(' '), /crosses ceiling/);

  const badTilt = structuredClone(run.state);
  badTilt.tiltX = 1.5;
  assert.match(checkStateSanity(badTilt).join(' '), /tiltX out of range/);

  const base = { tier: 0, x: 200, y: 500, vx: 0, vy: 0, angle: 0, spin: 0, r: 14, mass: 196, age: 0, boss: false };

  const overTier = structuredClone(run.state);
  overTier.maxTier = 0;
  if (overTier.bodies.length === 0) overTier.bodies = [{ id: 1, tier: 2, x: 240, y: 500, vx: 0, vy: 0, angle: 0, spin: 0, r: 25, mass: 625, age: 0 }];
  else overTier.bodies[0].tier = Math.max(overTier.bodies[0].tier, 1);
  assert.match(checkStateSanity(overTier).join(' '), /exceeds maxTier/);

  const badSpawns = structuredClone(run.state);
  badSpawns.spawnQueue = [{ tier: 0, x: -100, vx: 0, vy: 200, spin: 0, boss: false }];
  assert.match(checkStateSanity(badSpawns).join(' '), /spawn spec x out of bounds/);
  badSpawns.spawnQueue = [{ tier: 0, x: 200, vx: 0, vy: 9999, spin: 0, boss: false }];
  assert.match(checkStateSanity(badSpawns).join(' '), /spawn spec vy out of range/);
  badSpawns.spawnQueue = [{ tier: 0, x: 200, vx: 0, vy: 200, spin: 99, boss: false }];
  assert.match(checkStateSanity(badSpawns).join(' '), /spawn spec spin out of range/);
  badSpawns.spawnQueue = [{ tier: 0, x: 200, vx: 9999, vy: 200, spin: 0, boss: false }];
  assert.match(checkStateSanity(badSpawns).join(' '), /spawn spec vx out of range/);

  const zeroId = structuredClone(run.state);
  zeroId.bodies = [{ ...base, id: 0 }];
  assert.match(checkStateSanity(zeroId).join(' '), /invalid id/);
  const badTier = structuredClone(run.state);
  badTier.maxTier = 12;
  badTier.bodies = [{ ...base, id: 1, tier: 99 }];
  assert.match(checkStateSanity(badTier).join(' '), /invalid tier/);
  const negAge = structuredClone(run.state);
  negAge.bodies = [{ ...base, id: 1, age: -1 }];
  assert.match(checkStateSanity(negAge).join(' '), /negative age/);

  const dupIds = structuredClone(run.state);
  dupIds.bodies = [{ ...base, id: 1 }, { ...base, id: 1, x: 260 }];
  assert.match(checkStateSanity(dupIds).join(' '), /duplicate id/);

  const badOverTime = structuredClone(run.state);
  badOverTime.overTime = -3;
  assert.match(checkStateSanity(badOverTime).join(' '), /invalid overTime/);

  const badBoss = structuredClone(run.state);
  badBoss.bossRemaining = badBoss.bossTotal + 1;
  assert.match(checkStateSanity(badBoss).join(' '), /bossRemaining out of range/);
  badBoss.bossRemaining = 0;
  badBoss.overReason = 'explosion';
  assert.match(checkStateSanity(badBoss).join(' '), /overReason invalid/);
  const badBossBody = structuredClone(run.state);
  badBossBody.bodies = [{ ...base, id: 1, boss: true, tier: 2 }];
  assert.match(checkStateSanity(badBossBody).join(' '), /boss body 1 has wrong tier/);
  const badBossSpawn = structuredClone(run.state);
  badBossSpawn.spawnQueue = [{ tier: 3, x: 200, y: -100, vx: 0, vy: 0, spin: 0, boss: true }];
  assert.match(checkStateSanity(badBossSpawn).join(' '), /boss spawn spec y out of bounds/);
  badBossSpawn.spawnQueue = [{ tier: 3, x: 200, y: 400, vx: 1, vy: 0, spin: 0, boss: true }];
  assert.match(checkStateSanity(badBossSpawn).join(' '), /boss spawn spec must have zero velocity\/spin/);
  badBossSpawn.spawnQueue = [{ tier: 3, x: -50, y: 400, vx: 0, vy: 0, spin: 0, boss: true }];
  assert.match(checkStateSanity(badBossSpawn).join(' '), /spawn spec x out of bounds/);
  badBossSpawn.spawnQueue = [{ tier: 0, x: 200, vx: 0, vy: 200, spin: 0, boss: 'yes' }];
  assert.match(checkStateSanity(badBossSpawn).join(' '), /spawn spec has invalid boss flag/);

  const badBossFlags = structuredClone(run.state);
  badBossFlags.bodies = [{ ...base, id: 1, boss: 'yes' }];
  assert.match(checkStateSanity(badBossFlags).join(' '), /invalid boss flag/);
  badBossFlags.bodies = [{ ...base, id: 1, boss: true, tier: 3, x: -100 }];
  assert.match(checkStateSanity(badBossFlags).join(' '), /crosses left wall/);

  const badBossTimer = structuredClone(run.state);
  badBossTimer.bossRound = 1;
  badBossTimer.bossTotal = 2;
  badBossTimer.bossRemaining = 2;
  badBossTimer.bossActive = true;
  badBossTimer.bossTimeLimit = CONFIG.BOSS_TIME_LIMIT;
  badBossTimer.bossTimer = CONFIG.BOSS_TIME_LIMIT + 1;
  assert.match(checkStateSanity(badBossTimer).join(' '), /boss timer out of range/);
  badBossTimer.bossTimer = 10;
  badBossTimer.bossTimeLimit = CONFIG.BOSS_TIME_LIMIT - 1;
  assert.match(checkStateSanity(badBossTimer).join(' '), /bossTimeLimit invalid/);
  const badBossActive = structuredClone(run.state);
  badBossActive.bossActive = 'true';
  assert.match(checkStateSanity(badBossActive).join(' '), /bossActive is not a boolean/);
  const badBossTotal = structuredClone(run.state);
  badBossTotal.bossRound = 2;
  badBossTotal.bossTotal = 2;
  badBossTotal.bossRemaining = 2;
  badBossTotal.bossActive = true;
  badBossTotal.bossTimeLimit = engine.bossTimeForCount(2);
  badBossTotal.bossTimer = 10;
  assert.match(checkStateSanity(badBossTotal).join(' '), /bossTotal does not match bossRound/);

  const scaledBoss = structuredClone(run.state);
  scaledBoss.bossRound = 2;
  scaledBoss.bossTotal = 4;
  scaledBoss.bossRemaining = 4;
  scaledBoss.bossActive = true;
  scaledBoss.bossTimeLimit = engine.bossTimeForCount(4);
  scaledBoss.bossTimer = scaledBoss.bossTimeLimit - 1;
  assert.deepEqual(checkStateSanity(scaledBoss), []);
});

test('verifyFixture rejects hollow, malformed, duplicate and unreachable fixtures', async () => {
  const fixture = await loadFixture();
  const clone = () => structuredClone(fixture);
  const expectSchemaFailure = (bad, pattern) => {
    const result = verifyFixture(bad);
    assert.equal(result.ok, false);
    assert.ok(result.schemaErrors.length > 0, 'expected schema errors for ' + JSON.stringify(bad).slice(0, 80));
    assert.ok(result.schemaErrors.some((message) => pattern.test(message)), `wanted ${pattern}; got ${result.schemaErrors.join(' | ')}`);
  };

  expectSchemaFailure({}, /version/);
  expectSchemaFailure(null, /JSON object/);
  expectSchemaFailure([], /JSON object/);

  let bad = clone();
  delete bad.expected.stateHash;
  expectSchemaFailure(bad, /expected\.stateHash is missing/);

  bad = clone();
  bad.expected = {};
  expectSchemaFailure(bad, /expected\.status is missing/);

  bad = clone();
  bad.expected.extra = 1;
  expectSchemaFailure(bad, /expected\.extra is not a known key/);

  bad = clone();
  bad.expected.status = 'playing';
  expectSchemaFailure(bad, /expected\.status must be "over"/);

  bad = clone();
  delete bad.expected.overReason;
  expectSchemaFailure(bad, /expected\.overReason is missing/);

  bad = clone();
  bad.expected.overReason = 'explosion';
  expectSchemaFailure(bad, /expected\.overReason must be "overfill" or "boss"/);

  bad = clone();
  bad.fixedDt = '1/60';
  expectSchemaFailure(bad, /fixedDt must be "1\/120"/);

  bad = clone();
  bad.version = 2;
  expectSchemaFailure(bad, /version must be 1/);

  bad = clone();
  bad.seed = '';
  expectSchemaFailure(bad, /seed must be a non-empty string/);

  bad = clone();
  delete bad.bot;
  expectSchemaFailure(bad, /bot must be "tumble-v3"/);

  bad = clone();
  bad.bot = 'other';
  expectSchemaFailure(bad, /bot must be "tumble-v3"/);

  bad = clone();
  bad.description = '';
  expectSchemaFailure(bad, /description must be a non-empty string/);

  bad = clone();
  delete bad.description;
  expectSchemaFailure(bad, /description must be a non-empty string/);

  bad = clone();
  bad.maxSteps = 0;
  expectSchemaFailure(bad, /maxSteps must be a positive integer/);

  bad = clone();
  bad.actions[0].step = -1;
  expectSchemaFailure(bad, /non-negative integer/);

  bad = clone();
  bad.actions[0].step = 0.5;
  expectSchemaFailure(bad, /non-negative integer/);

  bad = clone();
  bad.actions[0].tiltX = Number.NaN;
  expectSchemaFailure(bad, /tiltX must be a finite number/);

  bad = clone();
  bad.actions[0].tiltY = 1.5;
  expectSchemaFailure(bad, /tiltY must be between -1 and 1/);

  bad = clone();
  bad.actions.reverse();
  expectSchemaFailure(bad, /not sorted/);

  bad = clone();
  bad.actions.push({ step: bad.maxSteps, tiltX: 0, tiltY: 0 });
  expectSchemaFailure(bad, /beyond maxSteps/);

  // Schema-valid but unreachable trailing action: game ends before this step.
  bad = clone();
  bad.actions.push({ step: fixture.maxSteps - 1, tiltX: 0, tiltY: 0 });
  let result = verifyFixture(bad);
  assert.equal(result.ok, false);
  assert.deepEqual(result.mismatches.map((m) => m.key), ['actionsRun']);

  // Missing expected fields must never be silently skipped.
  bad = clone();
  bad.expected = { ...bad.expected };
  delete bad.expected.score;
  result = verifyFixture(bad);
  assert.equal(result.ok, false);
  assert.ok(result.schemaErrors.some((message) => message.includes('expected.score')));

  // The verifyFixture runtime-sanity branch is exercised through the injectable step hook.
  result = verifyFixture(fixture, {
    onAfterStep(state, step) {
      if (step === fixture.expected.steps && state.bodies.length > 0) state.bodies[0].x = Number.NaN;
    }
  });
  assert.equal(result.ok, false);
  assert.ok(result.mismatches.some((m) => m.key === 'runtimeSanity'), 'runtimeSanity mismatch is reported');
});
