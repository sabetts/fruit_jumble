import test from 'node:test';
import assert from 'node:assert/strict';

import '../../src/js/tiers.js';
import '../../src/js/rng.js';
import '../../src/js/engine.js';

const { engine, tiers } = globalThis.FruitJumble;
const { WORLD, CONFIG } = engine;
const FIXED_DT = CONFIG.FIXED_DT;
const FLOOR = WORLD.FLOOR_Y;
const CEIL = WORLD.TOP_Y;
const RIM = WORLD.RIM_Y;
const EPS = 1e-6;

/** Ready game started into a sandbox with no automatic batches. */
function playing(seed = 'test') {
  const state = engine.createGame({ seed });
  assert.equal(engine.start(state), true);
  state.spawnQueue = [];
  state.spawnTimer = 0;
  state.batches = 0;
  state.nextBatchTimer = 1e9;
  return state;
}

/** Ready game started normally (first batch scheduled). */
function autoPlaying(seed = 'test') {
  const state = engine.createGame({ seed });
  assert.equal(engine.start(state), true);
  return state;
}

function place(state, tier, x, y, options) {
  return engine.addFruit(state, tier, x, y, options);
}

function tierOf(id) {
  const index = tiers.LIST.findIndex((t) => t.id === id);
  assert.ok(index >= 0, `unknown tier id ${id}`);
  return index;
}

/** Stack `rows` copies of a tier straight from the floor, exact silhouette touching. */
function placeTower(state, tier, rows = 3, x = WORLD.W / 2) {
  const ext = engine.tierExtents(tier, 0);
  const height = ext.maxY - ext.minY;
  const restY = FLOOR - ext.maxY;
  const bodies = [];
  for (let row = 0; row < rows; row++) {
    bodies.push(place(state, tier, x, restY - row * height));
  }
  return bodies;
}

function assertSane(state) {
  for (const b of state.bodies) {
    for (const key of ['x', 'y', 'vx', 'vy', 'angle', 'spin', 'r', 'mass']) {
      assert.ok(Number.isFinite(b[key]), `${key} is finite for body ${b.id}: ${b[key]}`);
    }
    assert.ok(Math.abs(b.spin) <= CONFIG.MAX_SPIN + EPS, `body ${b.id} spin ${b.spin} within cap`);
    const ext = engine.bodyExtents(b);
    assert.ok(b.x + ext.minX >= WORLD.LEFT - 0.02, `body ${b.id} inside left wall`);
    assert.ok(b.x + ext.maxX <= WORLD.RIGHT + 0.02, `body ${b.id} inside right wall`);
    assert.ok(b.y + ext.minY >= CEIL - 0.02, `body ${b.id} below ceiling`);
    assert.ok(b.y + ext.maxY <= FLOOR + 0.02, `body ${b.id} above floor`);
  }
  for (const key of ['time', 'score', 'batches', 'merges', 'tiltX', 'tiltY', 'nextBatchTimer', 'spawnTimer']) {
    assert.ok(Number.isFinite(state[key]), `${key} finite`);
  }
  assert.ok(Number.isFinite(state.overfillTimer) && state.overfillTimer >= 0 && state.overfillTimer <= CONFIG.OVERFILL_GRACE + EPS);
}

test('createGame builds a deterministic ready state with no fruit yet', () => {
  const a = engine.createGame({ seed: 'abc' });
  const b = engine.createGame({ seed: 'abc' });
  assert.deepEqual(a, b);
  assert.equal(a.status, 'ready');
  assert.equal(a.time, 0);
  assert.equal(a.score, 0);
  assert.equal(a.batches, 0);
  assert.equal(a.merges, 0);
  assert.equal(a.bodies.length, 0);
  assert.equal(a.spawnQueue.length, 0);
  assert.equal(a.tiltX, 0);
  assert.equal(a.tiltY, 0);
  assert.deepEqual(engine.gravityDir(a.tiltX, a.tiltY), { x: 0, y: 1 });

  const defaults = engine.createGame();
  assert.equal(defaults.seed, 'fruit-jumble');

  // Different seeds deal different first batches once started.
  const queues = new Set();
  for (let i = 0; i < 12; i++) {
    const s = autoPlaying(`seed-${i}`);
    queues.add(s.spawnQueue.map((q) => q.tier + ':' + Math.round(q.x)).join(','));
  }
  assert.ok(queues.size > 6, 'different seeds produce different opening batches');
});

test('lifecycle transitions are guarded and paused/ready states do not simulate', () => {
  const state = engine.createGame({ seed: 'life' });
  assert.equal(engine.pause(state), false);
  assert.equal(engine.resume(state), false);
  assert.equal(engine.togglePause(state), null);
  assert.equal(engine.forceNextBatch(state), null);
  assert.deepEqual(engine.step(state, FIXED_DT), []);
  assert.equal(state.time, 0);

  assert.equal(engine.start(state), true);
  assert.equal(engine.start(state), false);
  assert.equal(state.batches, 1);
  assert.equal(engine.pause(state), true);
  assert.equal(engine.pause(state), false);
  assert.equal(state.status, 'paused');
  state.accumulator = 0.004;
  const snapshot = JSON.stringify(state);
  assert.deepEqual(engine.step(state, FIXED_DT), []);
  assert.deepEqual(engine.advance(state, 0.5), []);
  assert.deepEqual(engine.run(state, 2), []);
  assert.equal(JSON.stringify(state), snapshot, 'paused game is frozen including its accumulator');
  assert.equal(state.accumulator, 0.004);
  state.accumulator = 0;
  assert.equal(engine.togglePause(state), 'playing');
  assert.equal(engine.togglePause(state), 'paused');
  assert.equal(engine.resume(state), true);
  assert.equal(state.accumulator, 0);
  assert.ok(engine.run(state, 0.1).length > 0);
  assert.ok(state.time > 0);
});

test('start schedules a deterministic first batch with drawable specs and timer', () => {
  const state = autoPlaying('first-batch');
  assert.equal(state.batches, 1);
  assert.equal(state.spawnQueue.length, engine.batchSizeFor(1));
  assert.equal(state.nextBatchTimer, engine.batchIntervalFor(1));
  assert.equal(state.batchInterval, engine.batchIntervalFor(1));
  for (const spec of state.spawnQueue) {
    assert.ok(Number.isInteger(spec.tier) && spec.tier >= 0 && spec.tier < tiers.DROPPABLE_COUNT);
    const ext = engine.tierExtents(spec.tier, 0);
    assert.ok(spec.x >= WORLD.LEFT - ext.minX + CONFIG.SPAWN_SIDE_PAD - EPS);
    assert.ok(spec.x <= WORLD.RIGHT - ext.maxX - CONFIG.SPAWN_SIDE_PAD + EPS);
    assert.ok(spec.vy >= CONFIG.SPAWN_VY_MIN - EPS && spec.vy <= CONFIG.SPAWN_VY_MAX + EPS);
    assert.ok(Math.abs(spec.vx) <= CONFIG.SPAWN_VX_JITTER + EPS);
    assert.ok(Math.abs(spec.spin) <= CONFIG.SPAWN_SPIN_JITTER + EPS);
  }
  const same = autoPlaying('first-batch');
  assert.deepEqual(same.spawnQueue, state.spawnQueue);
  assert.notDeepEqual(autoPlaying('other-seed').spawnQueue, state.spawnQueue);

  // Batch tuning curves shrink intervals and grow batches up to the cap.
  assert.equal(engine.batchSizeFor(1), CONFIG.BATCH_BASE_SIZE);
  assert.equal(engine.batchSizeFor(1 + CONFIG.BATCH_SIZE_STEP_EVERY), CONFIG.BATCH_BASE_SIZE + 1);
  assert.equal(engine.batchSizeFor(999), CONFIG.BATCH_MAX_SIZE);
  assert.ok(engine.batchIntervalFor(2) < engine.batchIntervalFor(1));
  assert.equal(engine.batchIntervalFor(999), CONFIG.BATCH_MIN_INTERVAL);
});

test('batches throw fruit in from the top, stagger spawns, and arrive on the timer', () => {
  const state = autoPlaying('throwing');
  const expectedCount = engine.batchSizeFor(1);
  const events = [];
  const spawnSteps = [];
  let guard = 0;
  while (state.spawnQueue.length > 0 && guard++ < 1000) {
    const evs = engine.step(state, FIXED_DT);
    for (const ev of evs) {
      events.push(ev);
      if (ev.type === 'spawn') spawnSteps.push(guard);
    }
  }
  const spawns = events.filter((e) => e.type === 'spawn');
  assert.equal(spawns.length, expectedCount);
  assert.equal(state.spawnQueue.length, 0);
  assert.equal(state.batches, 1);
  // Stagger averages SPAWN_STAGGER (0.085 s = 10.2 fixed steps) rather than rounding up to 0.1 s.
  assert.deepEqual(spawnSteps.slice(0, 3), [1, 11, 21]);
  const gaps = spawnSteps.slice(1).map((step, i) => step - spawnSteps[i]);
  for (const gap of gaps) assert.ok(gap === 10 || gap === 11, `spawn gap ${gap} steps`);
  const spanSeconds = (spawnSteps[spawnSteps.length - 1] - spawnSteps[0]) * FIXED_DT;
  const expectedSpan = (expectedCount - 1) * CONFIG.SPAWN_STAGGER;
  assert.ok(Math.abs(spanSeconds - expectedSpan) <= FIXED_DT, `batch span ${spanSeconds.toFixed(4)}s vs ${expectedSpan.toFixed(4)}s`);
  // Each fruit starts just below the ceiling, non-countable (incoming exemption).
  for (const sp of spawns) {
    assert.ok(sp.y > CEIL && sp.y < CEIL + 80, `spawn y ${sp.y} near the top`);
    assert.equal(sp.batch, 1);
  }
  for (const body of state.bodies) {
    const ext = engine.bodyExtents(body);
    assert.ok(body.y + ext.minY >= CEIL - 0.05);
  }
  assertSane(state);

  // Next batch fires when the countdown hits zero and emits one 'batch' event.
  state.nextBatchTimer = 0.05;
  const batchEvents = [];
  let guard2 = 0;
  while (state.batches < 2 && guard2++ < 1000) {
    for (const ev of engine.step(state, FIXED_DT)) batchEvents.push(ev);
  }
  assert.equal(state.batches, 2);
  const batch = batchEvents.find((e) => e.type === 'batch');
  assert.ok(batch, 'batch event emitted');
  assert.equal(batch.index, 2);
  assert.equal(batch.count, engine.batchSizeFor(2));
  assert.equal(batch.interval, engine.batchIntervalFor(2));
  assert.equal(state.nextBatchTimer, engine.batchIntervalFor(2));
  // The same fixed step released the first fruit of the new batch.
  assert.equal(state.spawnQueue.length, engine.batchSizeFor(2) - 1);
  assert.ok(batchEvents.some((e) => e.type === 'spawn' && e.batch === 2));
  assertSane(state);
});

test('batch spawn updates maxTier and an incoming merge preserves elapsed age', () => {
  const state = playing('spawn-maxtier');
  state.batches = 1;
  state.spawnQueue = [{ tier: 4, x: 224, vx: 0, vy: 180, spin: 0 }];
  state.spawnTimer = 0;
  const events = engine.step(state, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['spawn']);
  assert.equal(state.bodies[0].tier, 4);
  assert.equal(state.maxTier, 4, 'spawned Lemon updates maxTier even before any merge');
  assertSane(state);

  const merged = playing('incoming-age');
  place(merged, 0, 180, RIM - 70, { countable: false, age: 0.35 });
  place(merged, 0, 208, RIM - 70, { countable: false, age: 0.8 });
  const out = engine.step(merged, FIXED_DT);
  assert.deepEqual(out.map((e) => e.type), ['merge']);
  assert.equal(merged.bodies[0].countable, false);
  assert.ok(merged.bodies[0].age >= 0.8, `incoming merge keeps the older age (${merged.bodies[0].age})`);

  // Touch one countable fruit at 0.9 s old: it should fall back one step later, not restart a full second.
  const blend = playing('incoming-countable-merge');
  place(blend, 0, 180, RIM - 70, { countable: true, age: 0.9 });
  place(blend, 0, 208, RIM - 70, { countable: false, age: 0.2 });
  const blendEvents = engine.step(blend, FIXED_DT);
  assert.deepEqual(blendEvents.map((e) => e.type), ['merge']);
  assert.equal(blend.bodies[0].countable, true, 'merge of countable + incoming is countable immediately');
  assert.ok(blend.bodies[0].age >= 0.9);
  assert.ok(blend.overfillTimer > 0);
});

test('forceNextBatch schedules immediately only while playing', () => {
  const state = playing('force-batch');
  const info = engine.forceNextBatch(state);
  assert.deepEqual(info, { index: 1, count: engine.batchSizeFor(1), interval: engine.batchIntervalFor(1), boss: false, bossRound: 0 });
  assert.equal(state.batches, 1);
  assert.equal(state.nextBatchTimer, engine.batchIntervalFor(1));
  assert.equal(state.spawnQueue.length, info.count);
  engine.pause(state);
  assert.equal(engine.forceNextBatch(state), null);
  assert.equal(state.batches, 1);
});

test('tilt clamps inputs and maps continuously to gravity directions', () => {
  const state = playing('tilt');
  assert.deepEqual(engine.setTilt(state, 0.4, -0.25), { x: 0.4, y: -0.25 });
  assert.deepEqual(engine.setTilt(state, 99, -99), { x: 1, y: -1 });
  assert.deepEqual(engine.setTilt(state, -99, 99), { x: -1, y: 1 });
  assert.deepEqual(engine.setTilt(state, Number.NaN, Infinity), { x: 0, y: 0 });
  assert.deepEqual(engine.setTilt(state), { x: 0, y: 0 });

  assert.deepEqual(engine.gravityDir(0, 0), { x: 0, y: 1 });
  const right = engine.gravityDir(1, 0);
  assert.ok(right.x > 0.8 && right.y > 0.4, `full roll right points right and a bit down (${right.x}, ${right.y})`);
  const left = engine.gravityDir(-1, 0);
  assert.ok(Math.abs(left.x + right.x) < 1e-12 && Math.abs(left.y - right.y) < 1e-12);
  const up = engine.gravityDir(0, -1);
  assert.ok(up.x === 0 && up.y < -0.999, `pitch up tilts gravity toward the ceiling (${up.x}, ${up.y})`);
  const steep = engine.gravityDir(0, 1);
  assert.ok(steep.x === 0 && steep.y > 0.999);

  // No sign-flip discontinuity at straight up: tiny tx leans smoothly to one side.
  const a = engine.gravityDir(0.001, -1);
  const b = engine.gravityDir(0.002, -1);
  assert.ok(a.x > 0 && b.x > a.x && a.y < 0 && b.y < 0);

  // Combined roll + lift reaches a sideways-up direction.
  const diag = engine.gravityDir(1, -1);
  assert.ok(diag.x > 0.6 && diag.y < -0.1, `right+up tilt (${diag.x}, ${diag.y})`);
  for (let i = 0; i < 32; i++) {
    const tx = -1 + (2 * i) / 31;
    for (let j = 0; j < 9; j++) {
      const ty = -1 + (2 * j) / 8;
      const g = engine.gravityDir(tx, ty);
      assert.ok(Math.abs(Math.hypot(g.x, g.y) - 1) < 1e-9, 'gravityDir is a unit vector');
    }
  }
});

test('tilt makes gravity pull fruit sideways, upward to the ceiling, and back down', () => {
  const state = playing('gravity-pull');
  const body = place(state, 0, WORLD.W / 2, 420);
  engine.setTilt(state, 1, 0);
  engine.run(state, 0.25);
  assert.ok(body.x > WORLD.W / 2 + 20, `tilt right moved fruit right (${body.x})`);
  assert.ok(body.vx > 0);

  engine.setTilt(state, -1, 0);
  const xBefore = body.x;
  engine.run(state, 0.5);
  assert.ok(body.vx < 0, `tilt left drives vx negative (${body.vx})`);
  engine.run(state, 2.5);
  assert.ok(body.x < xBefore, 'tilt left rolls fruit back left');
  const ext = engine.bodyExtents(body);
  assert.ok(Math.abs(body.x + ext.minX - WORLD.LEFT) < 1.5, `rests against the left wall (${body.x})`);
  assertSane(state);

  const lifted = playing('gravity-up');
  const upBody = place(lifted, 2, 224, 500);
  engine.setTilt(lifted, 0, -1);
  engine.run(lifted, 2.2);
  const upExt = engine.bodyExtents(upBody);
  assert.ok(Math.abs(upBody.y + upExt.minY - CEIL) < 1.5, `tilt up rests against the ceiling (${upBody.y})`);
  assert.ok(upBody.y < 150, 'fruit moved to the top of the crate');
  assertSane(lifted);

  engine.setTilt(lifted, 0, 0);
  engine.run(lifted, 2.2);
  const downExt = engine.bodyExtents(upBody);
  assert.ok(Math.abs(upBody.y + downExt.maxY - FLOOR) < 1.5, 'neutral tilt settles back on the floor');
  assertSane(lifted);
});

test('a fruit settles on the floor, becomes countable, and keeps spin/angle still', () => {
  const state = playing('fall');
  const body = place(state, 0, 240, 300, { countable: false });
  engine.run(state, 2.4);
  assert.equal(state.status, 'playing');
  assert.ok(Math.abs(body.x - 240) < 0.5, `x settled at ${body.x}`);
  assert.ok(Math.abs(body.y - (FLOOR - body.r)) < 1.2, `y settled at ${body.y}`);
  assert.ok(Math.hypot(body.vx, body.vy) < 3, `resting speed was ${Math.hypot(body.vx, body.vy)}`);
  assert.equal(body.countable, true);
  assert.equal(state.overfillTimer, 0);
  assert.equal(engine.countOverfull(state), 0);
  const settledSpin = Math.abs(body.spin);
  const settledAngle = body.angle;
  engine.run(state, 0.5);
  assert.ok(Math.abs(body.spin) < 0.05, `spin settled to ${body.spin}`);
  assert.ok(Math.abs(body.angle - settledAngle) < 0.05, 'angle stops drifting');
  assert.ok(settledSpin < 0.2);
  assertSane(state);
});

test('a fruit visibly bounces off the floor with a shrinking second bounce', () => {
  const state = playing('floor-bounce');
  const body = place(state, 0, 240, 300, { vy: 900 });
  const restY = FLOOR - body.r;
  let bounceSpeed = 0;
  let bounced = false;
  for (let i = 0; i < 120 * 2 && !bounced; i++) {
    engine.step(state, FIXED_DT);
    if (body.y >= restY - 1e-3 && body.vy < -CONFIG.BOUNCE_THRESHOLD) {
      bounced = true;
      bounceSpeed = -body.vy;
    }
  }
  assert.equal(bounced, true, 'fruit rebounds upward after hitting the floor');
  assert.ok(bounceSpeed > CONFIG.FLOOR_RESTITUTION * 800, `bounce speed ${bounceSpeed} reflects FLOOR_RESTITUTION`);

  let apexY = body.y;
  while (body.vy < 0 && state.time < 3) {
    engine.step(state, FIXED_DT);
    apexY = Math.min(apexY, body.y);
  }
  const rise = restY - apexY;
  assert.ok(rise > 40, `first bounce rose only ${rise.toFixed(1)} world units`);

  let secondApexY = restY;
  let secondBounceSpeed = 0;
  for (let i = 0; i < 120 * 3; i++) {
    engine.step(state, FIXED_DT);
    if (body.y >= restY - 1e-3 && body.vy < -CONFIG.BOUNCE_THRESHOLD) {
      secondBounceSpeed = -body.vy;
      secondApexY = body.y;
      while (body.vy < 0 && state.time < 5) {
        engine.step(state, FIXED_DT);
        secondApexY = Math.min(secondApexY, body.y);
      }
      break;
    }
  }
  const secondRise = restY - secondApexY;
  assert.ok(secondBounceSpeed > 0 && secondRise > 0, 'a second bounce is visible');
  assert.ok(secondRise < rise * 0.4, `second bounce ${secondRise.toFixed(1)} should shrink from ${rise.toFixed(1)}`);
  engine.run(state, 2.4);
  assert.ok(Math.abs(body.y - restY) < 1.2, `settled at y ${body.y}`);
  assert.ok(Math.hypot(body.vx, body.vy) < 3, `resting speed was ${Math.hypot(body.vx, body.vy)}`);
  assertSane(state);
});

test('a falling fruit bounces off a different fruit before settling', () => {
  const state = playing('fruit-bounce');
  const cherryR = tiers.LIST[0].r;
  const lemonExt = engine.tierExtents(4, 0);
  const cherry = place(state, 0, WORLD.W / 2, FLOOR - cherryR);
  const lemon = place(state, 4, WORLD.W / 2, FLOOR - cherryR * 2 - lemonExt.maxY - 170, { vy: 800 });
  let bounced = false;
  let bounceSpeed = 0;
  let apexY = lemon.y;
  for (let i = 0; i < 120 * 2 && !bounced; i++) {
    engine.step(state, FIXED_DT);
    if (lemon.vy < -CONFIG.BOUNCE_THRESHOLD) {
      bounced = true;
      bounceSpeed = -lemon.vy;
      apexY = lemon.y;
    }
  }
  assert.equal(bounced, true, 'falling fruit rebounds upward off the fruit below it');
  assert.ok(bounceSpeed > 300 && bounceSpeed < 700, `fruit bounce speed ${bounceSpeed} reflects FRUIT_RESTITUTION`);
  while (lemon.vy < 0 && state.time < 3) {
    engine.step(state, FIXED_DT);
    apexY = Math.min(apexY, lemon.y);
  }
  const contactY = FLOOR - cherryR * 2 - lemonExt.maxY;
  assert.ok(contactY - apexY > 20, `fruit bounce rose only ${(contactY - apexY).toFixed(1)} above contact`);
  engine.run(state, 3);
  assert.equal(state.merges, 0);
  assert.ok(Math.abs(lemon.y - contactY) < 1.5, `lemon settled on cherry at ${lemon.y}, expected ${contactY}`);
  assert.ok(Math.hypot(lemon.vx, lemon.vy) < 3, `resting speed was ${Math.hypot(lemon.vx, lemon.vy)}`);
  assert.ok(cherry);
  assertSane(state);
});

test('a falling fruit merges with a matching fruit instead of bouncing off it', () => {
  const state = playing('merge-not-bounce');
  place(state, 0, 240, FLOOR - 14);
  place(state, 0, 240, 300, { vy: 500 });
  engine.run(state, 1.2);
  assert.equal(state.merges, 1);
  assert.equal(state.score, 1);
  assert.equal(state.bodies.length, 1);
  assert.equal(state.bodies[0].tier, 1);
  assertSane(state);
});

test('fast top-tier Dragon fruits bounce off each other because they never merge', () => {
  const state = playing('dragonfruit-bounce');
  const tier = tiers.MAX_TIER;
  const ext = engine.tierExtents(tier, 0);
  place(state, tier, WORLD.W / 2, FLOOR - ext.maxY);
  const falling = place(state, tier, WORLD.W / 2, 300, { vy: 650 });
  let bounced = false;
  for (let i = 0; i < 120 * 2 && !bounced; i++) {
    engine.step(state, FIXED_DT);
    if (falling.vy < -CONFIG.BOUNCE_THRESHOLD) bounced = true;
  }
  assert.equal(bounced, true, 'Dragon fruit rebounds off Dragon fruit');
  engine.run(state, 3);
  assert.equal(state.merges, 0);
  assert.equal(state.bodies.length, 2);
  assert.ok(Math.hypot(falling.vx, falling.vy) < 3, `resting speed ${Math.hypot(falling.vx, falling.vy)}`);
  assertSane(state);
});

test('floor restitution only applies above BOUNCE_THRESHOLD', () => {
  const low = playing('bounce-low');
  const lowBody = place(low, 2, 224, FLOOR - 25, { vy: CONFIG.BOUNCE_THRESHOLD - CONFIG.GRAVITY * FIXED_DT });
  engine.step(low, FIXED_DT);
  assert.ok(lowBody.vy <= 0 && lowBody.vy > -1e-6, `impact at/below threshold should stop, vy ${lowBody.vy}`);

  const high = playing('bounce-high');
  const highBody = place(high, 2, 224, FLOOR - 25, { vy: CONFIG.BOUNCE_THRESHOLD });
  const impact = (CONFIG.BOUNCE_THRESHOLD + CONFIG.GRAVITY * FIXED_DT) * (1 - CONFIG.AIR_DRAG * FIXED_DT);
  engine.step(high, FIXED_DT);
  const expected = -CONFIG.FLOOR_RESTITUTION * impact;
  assert.ok(expected < -40);
  assert.ok(Math.abs(highBody.vy - expected) < 1e-6, `expected rebound ${expected}, got ${highBody.vy}`);
  assertSane(low);
  assertSane(high);
});

test('side walls and ceiling contain fruit pushed by full tilt', () => {
  for (const side of [-1, 1]) {
    const state = playing(`wall-${side}`);
    const body = place(state, 2, WORLD.W / 2, 420);
    engine.setTilt(state, side, 0);
    engine.run(state, 2.5);
    const ext = engine.bodyExtents(body);
    const edge = side < 0 ? body.x + ext.minX : body.x + ext.maxX;
    const expected = side < 0 ? WORLD.LEFT : WORLD.RIGHT;
    assert.ok(Math.abs(edge - expected) <= 1.5, `settled near wall ${side} from edge ${edge}`);
    assertSane(state);
  }
});

test('rotated compound silhouettes and merges stay inside every corner of the closed crate', () => {
  for (const [tx, ty] of [[1, 0], [-1, 0], [0, -1], [1, -1], [-1, -1], [1, 1], [-1, 1]]) {
    const state = playing(`corner-${tx}-${ty}`);
    engine.setTilt(state, tx, ty);
    const banana = place(state, tierOf('banana'), 224, 400, { angle: 0.7, spin: 6 });
    const pineapple = place(state, tierOf('pineapple'), 224, 400, { angle: -0.4, spin: -5 });
    const pear = place(state, tierOf('pear'), 224, 400, { angle: 1.1, spin: 4 });
    engine.run(state, 2.5);
    assert.equal(state.status, 'playing');
    assert.ok(banana && pineapple && pear);
    assert.ok(state.bodies.length >= 1);
    assertSane(state);
  }

  // A merge at the ceiling still clamps the newborn inside the lid.
  const topMerge = playing('top-merge');
  const tier = tierOf('watermelon');
  const ext = engine.tierExtents(tier, 0);
  const y = CEIL - ext.minY + 2;
  place(topMerge, tier, 160, y);
  place(topMerge, tier, 160 + ext.maxX * 1.7, y);
  const events = engine.step(topMerge, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['merge']);
  const born = topMerge.bodies.find((b) => b.tier === tier + 1);
  assert.ok(born);
  const bornExt = engine.bodyExtents(born);
  assert.ok(born.y + bornExt.minY >= CEIL - 1e-9, 'merged Dragon fruit stays below the lid');
  assertSane(topMerge);
});

test('leading fruits merge only when their upright silhouettes actually touch', () => {
  const state = playing('shape-collision');
  const pear = tierOf('pear');
  const pearR = tiers.LIST[pear].r;
  const ext = engine.tierExtents(pear, 0);
  assert.ok(ext.maxX < pearR * 0.8, 'Pear sides are narrower than the nominal ladder radius');
  assert.ok(ext.maxY > pearR * 0.9, 'Pear reaches its full height');
  const y = FLOOR - ext.maxY;
  place(state, pear, 150, y);
  place(state, pear, 150 + pearR * 1.8, y);
  engine.run(state, 0.3);
  assert.equal(state.merges, 0, 'two Pears 1.8R apart have a visible gap and must not merge');
  assert.equal(state.bodies.length, 2);
  assert.ok(Math.abs(state.bodies[1].x - state.bodies[0].x - pearR * 1.8) < 0.1);
  assertSane(state);

  const close = playing('shape-collision-close');
  place(close, pear, 150, y);
  place(close, pear, 150 + ext.maxX * 2, y);
  const events = engine.step(close, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['merge'], 'Pears merge when their wide bases meet');
});

test('lemon silhouette is a wide lens, not a ball', () => {
  const R = tiers.LIST[4].r;
  const ext = engine.tierExtents(4, 0);
  assert.ok(Math.abs(ext.maxX - R * 0.88) < 1e-6, `lemon half-width ${ext.maxX} is 0.88R`);
  assert.ok(Math.abs(ext.maxY - R * 0.6) < 1e-6, `lemon half-height ${ext.maxY} is 0.6R`);
  assert.ok(ext.maxX > ext.maxY * 1.4, 'lemon lens is wider than tall');
  const state = playing('lemon-shape');
  const lemon = place(state, 4, 224, FLOOR - ext.maxY);
  assert.equal(engine.bodyCircles(lemon).length, 5);
  assert.ok(Math.abs(lemon.y - (FLOOR - ext.maxY)) < 1e-9);
  assertSane(state);
});

test('strawberry silhouette has wide shoulders and a tapered tip', () => {
  const R = tiers.LIST[1].r;
  const ext = engine.tierExtents(1, 0);
  assert.equal(tiers.SHAPES[1].length, 3);
  assert.ok(Math.abs(ext.maxX - R * 0.94) < 1e-6, `strawberry half-width ${ext.maxX} is 0.94R`);
  assert.ok(Math.abs(ext.minY + R * 0.8) < 1e-6, `strawberry top ${ext.minY} is -0.80R`);
  assert.ok(Math.abs(ext.maxY - R * 0.88) < 1e-6, `strawberry bottom ${ext.maxY} is +0.88R`);
  const state = playing('strawberry-shape');
  const berry = place(state, 1, WORLD.W / 2, FLOOR - ext.maxY);
  assert.equal(engine.bodyCircles(berry).length, 3);
  assert.ok(berry.y + ext.maxY <= FLOOR + 1e-9);
  assertSane(state);
});

test('compound silhouettes match their body extents and circle counts', () => {
  const banana = tierOf('banana');
  const bananaExt = engine.tierExtents(banana, 0);
  const bR = tiers.LIST[banana].r;
  assert.equal(tiers.SHAPES[banana].length, 9);
  assert.ok(Math.abs(bananaExt.maxX - bR * 1.21) < 0.01 * bR && Math.abs(bananaExt.maxY - bR * 0.7) < 0.01 * bR);
  assert.ok(Math.abs(bananaExt.minY + bR * 0.53) < 0.01 * bR);
  assert.ok(
    bananaExt.maxX - bananaExt.minX > (bananaExt.maxY - bananaExt.minY) * 1.6,
    'banana is a long crescent silhouette'
  );

  const pineapple = tierOf('pineapple');
  const pExt = engine.tierExtents(pineapple, 0);
  const pR = tiers.LIST[pineapple].r;
  assert.equal(tiers.SHAPES[pineapple].length, 7);
  assert.ok(pExt.maxY > pExt.maxX * 1.35, 'pineapple is clearly taller than it is wide');
  assert.ok(Math.abs(pExt.minX + pR * 0.58) < 1e-6 && Math.abs(pExt.maxY - pR * 0.82) < 1e-6);

  const melon = tierOf('watermelon');
  const mExt = engine.tierExtents(melon, 0);
  const mR = tiers.LIST[melon].r;
  assert.equal(tiers.SHAPES[melon].length, 7);
  assert.ok(mExt.maxX > mR && mExt.maxY < mR, 'watermelon ellipse is wider than the nominal radius and shorter');
  assert.ok(Math.abs(mExt.maxX - mR * 1.14) < 1e-6 && Math.abs(mExt.maxY - mR * 0.84) < 1e-6);

  const dragon = tiers.MAX_TIER;
  assert.equal(tiers.LIST[dragon].id, 'dragonfruit');
  const dExt = engine.tierExtents(dragon, 0);
  const dR = tiers.LIST[dragon].r;
  assert.equal(tiers.SHAPES[dragon].length, 7);
  assert.ok(dExt.maxY > dExt.maxX, 'dragon fruit is an upright oval');
  assert.ok(Math.abs(dExt.maxX - dR * 0.8) < 1e-6 && Math.abs(dExt.maxY - dR * 0.92) < 1e-6);

  // Every compound tier rests on its real silhouette bottom, not the nominal radius.
  const compounds = [1, tierOf('lemon'), banana, tierOf('pear'), pineapple, melon, dragon];
  for (const tier of compounds) {
    const state = playing(`compound-floor-${tier}`);
    const ext = engine.tierExtents(tier, 0);
    const body = place(state, tier, WORLD.W / 2, FLOOR - ext.maxY - 4);
    assert.ok(body.y + ext.maxY <= FLOOR + 1e-9);
    engine.run(state, 1.5);
    const settledExt = engine.bodyExtents(body);
    assert.ok(body.y + settledExt.maxY <= FLOOR + 0.02, `${tiers.LIST[tier].id} above floor`);
    assert.ok(Math.abs(body.y + settledExt.maxY - FLOOR) < 1.5, `${tiers.LIST[tier].id} settles on its silhouette bottom`);
    assertSane(state);
  }
});

test('strawberry shoulders and banana tips collide at their real silhouette edges', () => {
  const berryExt = engine.tierExtents(1, 0);
  const gap = playing('strawberry-gap');
  const sep = berryExt.maxX * 2 + 4;
  place(gap, 1, WORLD.W / 2 - sep / 2, FLOOR - berryExt.maxY);
  place(gap, 1, WORLD.W / 2 + sep / 2, FLOOR - berryExt.maxY);
  engine.run(gap, 0.2);
  assert.equal(gap.merges, 0, 'strawberries with a visible shoulder gap do not merge');
  assert.equal(gap.bodies.length, 2);

  const berryTouch = playing('strawberry-touch');
  const berrySep = berryExt.maxX * 2 * 0.94;
  place(berryTouch, 1, WORLD.W / 2 - berrySep / 2, FLOOR - berryExt.maxY);
  place(berryTouch, 1, WORLD.W / 2 + berrySep / 2, FLOOR - berryExt.maxY);
  const berryEvents = engine.step(berryTouch, FIXED_DT);
  assert.deepEqual(berryEvents.map((e) => e.type), ['merge']);

  const banana = tierOf('banana');
  const bananaExt = engine.tierExtents(banana, 0);
  const bananaGap = playing('banana-gap');
  const bsep = bananaExt.maxX * 2 + 6;
  place(bananaGap, banana, WORLD.W / 2 - bsep / 2, FLOOR - bananaExt.maxY);
  place(bananaGap, banana, WORLD.W / 2 + bsep / 2, FLOOR - bananaExt.maxY);
  engine.run(bananaGap, 0.2);
  assert.equal(bananaGap.merges, 0, 'banana tips with a gap do not merge');
  assert.equal(bananaGap.bodies.length, 2);

  const bananaTouch = playing('banana-touch');
  const bsepTouch = bananaExt.maxX * 2 * 0.99;
  place(bananaTouch, banana, WORLD.W / 2 - bsepTouch / 2, FLOOR - bananaExt.maxY);
  place(bananaTouch, banana, WORLD.W / 2 + bsepTouch / 2, FLOOR - bananaExt.maxY);
  const bananaEvents = engine.step(bananaTouch, FIXED_DT);
  assert.deepEqual(bananaEvents.map((e) => e.type), ['merge'], 'banana tips merge when they meet');
  assertSane(gap);
  assertSane(bananaGap);
});

test('merge rotation uses a wrapped circular average across ±π', () => {
  const state = playing('merge-angle-wrap');
  place(state, 0, 200, FLOOR - 14, { angle: Math.PI * 0.94 });
  place(state, 0, 228, FLOOR - 14, { angle: -Math.PI * 0.94 });
  const events = engine.step(state, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['merge']);
  const merged = state.bodies[0];
  assert.equal(merged.tier, 1);
  assert.ok(Math.abs(Math.abs(merged.angle) - Math.PI) < 0.15, `merged angle ${merged.angle} stays near ±π`);
  assertSane(state);
});

test('rotated silhouettes change extents, containment and overfill top', () => {
  const pear = tierOf('pear');
  const upright = engine.tierExtents(pear, 0);
  const turned = engine.tierExtents(pear, Math.PI / 2);
  assert.ok(turned.maxX > upright.maxX + 10, 'rotated Pear is wider sideways');
  assert.ok(turned.maxY < upright.maxY - 10, 'rotated Pear is shorter vertically');

  const state = playing('rotated-containment');
  const body = place(state, pear, WORLD.LEFT, FLOOR - 10, { angle: Math.PI / 2 });
  const ext = engine.bodyExtents(body);
  assert.ok(body.x + ext.minX >= WORLD.LEFT - 0.02);
  assert.ok(body.x + ext.maxX <= WORLD.RIGHT + 0.02);
  assert.ok(body.y + ext.maxY <= FLOOR + 0.02);
  const spun = place(state, 1, 224, 300, { angle: Math.PI * 4, spin: CONFIG.MAX_SPIN });
  engine.step(state, FIXED_DT);
  assert.ok(spun.angle >= -Math.PI - 1e-9 && spun.angle <= Math.PI + 1e-9, `angle wrapped to ${spun.angle}`);
  assertSane(state);

  const y = WORLD.RIM_Y - (turned.minY + upright.minY) / 2;
  const rotated = playing('rotated-safe');
  place(rotated, pear, 224, y, { angle: Math.PI / 2 });
  assert.equal(engine.countOverfull(rotated), 0, 'rotated Pear top stays below the rim');
  const vertical = playing('upright-over');
  place(vertical, pear, 224, y, { angle: 0 });
  assert.equal(engine.countOverfull(vertical), 1, 'upright Pear top pokes above the same rim line');
});

test('two matching fruit merge into the next tier, score and emit one event', () => {
  const state = playing('merge');
  const a = place(state, 0, 150, FLOOR - 14);
  const b = place(state, 0, 178, FLOOR - 14);
  const events = engine.step(state, FIXED_DT);
  assert.equal(state.bodies.length, 1);
  assert.equal(state.bodies[0].tier, 1);
  assert.equal(a.tier, 0);
  assert.equal(b.tier, 0);
  assert.equal(state.score, 1);
  assert.equal(state.merges, 1);
  assert.equal(state.maxTier, 1);
  assert.equal(state.bodies[0].countable, true);
  assert.ok(Math.abs(state.bodies[0].x - 164) < 0.5);
  assert.deepEqual(events.map((e) => e.type), ['merge']);
  const event = events[0];
  assert.equal(event.tier, 1);
  assert.equal(event.fromTier, 0);
  assert.equal(event.gained, 1);
  assert.equal(event.score, 1);
  assert.deepEqual(event.mergedIds, [a.id, b.id]);
  assert.equal(event.bodyId, state.bodies[0].id);
  assert.equal(state.bodies[0].tier, 1);
  assertSane(state);
});

test('spin is capped and decays to rest quickly instead of spinning forever', () => {
  const cap = playing('spin-cap');
  const fresh = place(cap, 1, 240, 200, { spin: 999 });
  engine.step(cap, FIXED_DT);
  assert.ok(Math.abs(fresh.spin) <= CONFIG.MAX_SPIN + EPS, `spin clamped to ${fresh.spin}`);

  const air = playing('spin-air');
  const spinning = place(air, 1, 240, 160, { spin: CONFIG.MAX_SPIN });
  engine.run(air, 0.5);
  assert.ok(Math.abs(spinning.spin) < CONFIG.MAX_SPIN * 0.15, `air spin after 0.5s was ${spinning.spin}`);

  const floor = playing('spin-floor');
  const roller = place(floor, 0, 150, FLOOR - 14, { vx: 420 });
  let peak = 0;
  for (let i = 0; i < 120; i++) {
    engine.step(floor, FIXED_DT);
    peak = Math.max(peak, Math.abs(roller.spin));
  }
  assert.ok(peak <= CONFIG.MAX_SPIN + EPS, `rolling spin peak ${peak}`);
  engine.run(floor, 1.0);
  const settledSpin = Math.abs(roller.spin);
  const settledAngle = roller.angle;
  engine.run(floor, 0.5);
  assert.ok(settledSpin < 0.2, `spin after a second of rest was ${settledSpin}`);
  assert.ok(Math.abs(roller.angle - settledAngle) < 0.08, `angle kept drifting by ${Math.abs(roller.angle - settledAngle)}`);
  assertSane(floor);
});

test('merging gives the new fruit a visible pop and shoves nearby fruit outward', () => {
  const state = playing('merge-blast');
  const berryExt = engine.tierExtents(1, 0);
  place(state, 0, 150, FLOOR - 14);
  place(state, 0, 178, FLOOR - 14);
  const near = place(state, 1, 220, FLOOR - berryExt.maxY);
  const far = place(state, 1, 380, FLOOR - berryExt.maxY);
  const events = engine.step(state, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['merge']);
  const merged = state.bodies.find((b) => b.id === events[0].bodyId);
  assert.ok(merged, 'merged fruit exists');
  assert.ok(merged.vy < -CONFIG.MERGE_POP * 0.5, `merged fruit pops upward at ${merged.vy} u/s`);
  assert.ok(near.vx > 20, `nearby fruit is pushed right at ${near.vx} u/s`);
  assert.equal(far.vx, 0);
  assert.equal(far.vy, 0);
  const startY = merged.y;
  let apexY = startY;
  for (let i = 0; i < 18; i++) {
    engine.step(state, FIXED_DT);
    apexY = Math.min(apexY, merged.y);
  }
  assert.ok(startY - apexY > 4, `merged fruit rose only ${startY - apexY} world units`);
  assertSane(state);
});

test('same-step merge shockwaves skip consumed and newly born fruit deterministically', () => {
  function build() {
    const state = playing('blast-same-step');
    for (const x of [140, 168, 196, 224]) place(state, 0, x, FLOOR - 14);
    const bystander = place(state, 4, 260, FLOOR - 75);
    return { state, bystander };
  }
  const first = build();
  const events = engine.step(first.state, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['merge', 'merge']);
  assert.equal(first.state.bodies.length, 3);
  const born1 = first.state.bodies.find((b) => b.id === events[0].bodyId);
  const born2 = first.state.bodies.find((b) => b.id === events[1].bodyId);
  assert.equal(born1.vx, 0, 'first newborn never gets hit by the later same-step shockwave');
  assert.ok(born2.vx > 20, 'second pair still merges with its own blast-modified survivor velocity');
  assert.ok(first.bystander.vx > 20, 'nearby pre-step survivor is shoved outward');
  assert.ok(first.bystander.vy < 0, 'shockwave direction points away from the merge center');

  const second = build();
  const repeated = engine.step(second.state, FIXED_DT);
  assert.deepEqual(repeated, events);
  assert.deepEqual(second.state.bodies, first.state.bodies, 'same-step blast order is deterministic');
  assertSane(first.state);
});

test('merging produces every tier with the expected points and never merges the top-tier Dragon fruit', () => {
  for (let tier = 0; tier < tiers.MAX_TIER; tier++) {
    const state = playing(`tier-${tier}`);
    const ext = engine.tierExtents(tier, 0);
    const yRest = FLOOR - ext.maxY;
    // Side-by-side with slight overlap: works for wide, tall and concave silhouettes alike.
    place(state, tier, WORLD.W / 2 - ext.maxX * 0.8, yRest);
    place(state, tier, WORLD.W / 2 + ext.maxX * 0.8, yRest);
    const events = engine.run(state, 0.08);
    assert.equal(state.merges, 1, `tier ${tier} merges once`);
    assert.equal(state.bodies.length, 1);
    assert.equal(state.bodies[0].tier, tier + 1);
    assert.equal(state.score, tiers.pointsFor(tier + 1));
    assert.equal(state.maxTier, tier + 1);
    assert.deepEqual(events.map((e) => e.type), ['merge']);
    if (tier + 1 === tiers.MAX_TIER) {
      assert.equal(state.status, 'playing', 'a lone top-tier Dragon fruit is safe');
    }
    assertSane(state);
  }

  const maxed = playing('top-tier');
  const top = engine.tierExtents(tiers.MAX_TIER, 0);
  const topRest = FLOOR - top.maxY;
  place(maxed, tiers.MAX_TIER, 224, topRest);
  place(maxed, tiers.MAX_TIER, 224, topRest - (top.maxY - top.minY));
  assert.deepEqual(engine.run(maxed, 0.5), []);
  assert.equal(maxed.bodies.length, 2);
  assert.equal(maxed.score, 0);
  assert.equal(maxed.merges, 0);
  assertSane(maxed);
});

test('non-matching or far-apart fruit do not merge', () => {
  const different = playing('different');
  place(different, 0, 150, FLOOR - 14);
  place(different, 1, 150 + 19 + 14, FLOOR - 19);
  engine.run(different, 0.5);
  assert.equal(different.merges, 0);
  assert.equal(different.score, 0);
  assert.equal(different.bodies.length, 2);

  const far = playing('far');
  place(far, 2, 120, FLOOR - 25);
  place(far, 2, 340, FLOOR - 25);
  engine.run(far, 1);
  assert.equal(far.merges, 0);
  assert.equal(far.bodies.length, 2);
});

test('a merge can cascade into another merge on the next fixed step', () => {
  const state = playing('cascade');
  place(state, 0, 150, FLOOR - 14);
  place(state, 0, 178, FLOOR - 14);
  place(state, 1, 164, FLOOR - 45);
  const first = engine.step(state, FIXED_DT);
  assert.deepEqual(first.map((e) => [e.type, e.tier]), [['merge', 1]]);
  const second = engine.step(state, FIXED_DT);
  assert.deepEqual(second.map((e) => [e.type, e.tier]), [['merge', 2]]);
  assert.equal(state.score, 4);
  assert.equal(state.merges, 2);
  assert.equal(state.bodies.length, 1);
  assert.equal(state.bodies[0].tier, 2);
  assertSane(state);
});

test('three of a kind consume only two fruit per step; four fruit form two pairs', () => {
  const three = playing('three');
  [140, 168, 196].forEach((x) => place(three, 0, x, FLOOR - 14));
  engine.run(three, 0.02);
  assert.equal(three.merges, 1);
  assert.equal(three.score, 1);
  assert.equal(three.bodies.length, 2);
  assert.deepEqual(three.bodies.map((b) => b.tier).sort(), [0, 1]);

  const four = playing('four');
  [140, 168, 196, 224].forEach((x) => place(four, 0, x, FLOOR - 14));
  engine.run(four, 0.02);
  assert.equal(four.merges, 2);
  assert.equal(four.score, 2);
  assert.equal(four.bodies.length, 2);
  assert.deepEqual(four.bodies.map((b) => b.tier), [1, 1]);
  assert.equal(engine.countOverfull(four), 0);
  assertSane(four);
});

test('merged fruit spawned beside a wall or ceiling is clamped inside the crate', () => {
  const state = playing('edge-merge');
  const fromTier = tiers.MAX_TIER - 1;
  const ext = engine.tierExtents(fromTier, 0);
  const restY = FLOOR - ext.maxY;
  const h = ext.maxY - ext.minY;
  place(state, fromTier, WORLD.RIGHT, restY);
  place(state, fromTier, WORLD.RIGHT, restY - h);
  engine.run(state, 0.05);
  const topTier = state.bodies.find((b) => b.tier === tiers.MAX_TIER);
  assert.ok(topTier, 'a top-tier fruit was created');
  const topExt = engine.bodyExtents(topTier);
  assert.ok(topTier.x + topExt.maxX <= WORLD.RIGHT + 1e-9);
  assert.ok(topTier.x + topExt.minX >= WORLD.LEFT - 1e-9);
  assert.ok(topTier.y + topExt.minY >= CEIL - 1e-9);
  assertSane(state);
});

test('overfill timer starts for countable fruit above the rim and ends the game after the grace period', () => {
  const state = playing('tower');
  placeTower(state, tiers.MAX_TIER, 3);
  assert.equal(engine.countOverfull(state), 1, 'only the top fruit protrudes above the rim');
  assert.deepEqual(engine.run(state, 1.0), []);
  assert.ok(Math.abs(state.overfillTimer - 1.0) < 0.02, `timer after 1s was ${state.overfillTimer}`);
  assert.equal(state.status, 'playing');
  const events = engine.run(state, CONFIG.OVERFILL_GRACE - 1.0 + 0.1);
  assert.equal(state.status, 'over');
  assert.equal(state.overfillTimer, CONFIG.OVERFILL_GRACE);
  assert.deepEqual(events.map((e) => e.type), ['gameover']);
  assert.equal(events[0].score, 0);
  assert.ok(Math.abs(state.overTime - CONFIG.OVERFILL_GRACE) < 0.03, `gameover at ${state.overTime}`);
  const frozen = JSON.stringify(state);
  assert.deepEqual(engine.run(state, 2), []);
  assert.deepEqual(engine.step(state, FIXED_DT), []);
  assert.equal(engine.forceNextBatch(state), null);
  assert.equal(JSON.stringify(state), frozen);
  assertSane(state);
});

test('freshly thrown fruit is exempt until it enters the crate or touches another fruit', () => {
  const state = autoPlaying('incoming');
  state.spawnQueue = [state.spawnQueue[0]];
  const events = engine.step(state, FIXED_DT);
  const spawn = events.find((e) => e.type === 'spawn');
  assert.ok(spawn);
  const body = state.bodies[0];
  assert.equal(body.countable, false);
  assert.ok(body.y + engine.bodyExtents(body).minY < RIM, 'still above the rim near the ceiling');
  assert.equal(state.overfillTimer, 0);
  assert.equal(engine.countOverfull(state), 0);
  engine.run(state, 0.05);
  assert.equal(state.overfillTimer, 0);
  engine.run(state, 1.2);
  assert.equal(body.countable, true);
  assert.equal(state.overfillTimer, 0);
  assert.equal(state.status, 'playing');
});

test('uncountable fruit above the rim does not advance the timer; touching another fruit makes it countable', () => {
  const floating = playing('floating');
  engine.setTilt(floating, 0, -1);
  const body = place(floating, tiers.MAX_TIER, WORLD.W / 2, RIM - 20, { countable: false });
  engine.run(floating, 0.02);
  assert.ok(engine.bodyExtents(body).minY + body.y < RIM, 'floating body silhouette top is above the rim');
  assert.equal(floating.overfillTimer, 0);
  assert.equal(engine.countOverfull(floating), 0);

  const touching = playing('touching');
  const tower = placeTower(touching, tiers.MAX_TIER, 2);
  const ext = engine.tierExtents(tiers.MAX_TIER, 0);
  const height = ext.maxY - ext.minY;
  const restY = FLOOR - ext.maxY;
  const top = place(touching, tiers.MAX_TIER, WORLD.W / 2, restY - 2 * height, { countable: false });
  engine.step(touching, FIXED_DT);
  assert.equal(tower[0].countable, true);
  assert.equal(tower[1].countable, true);
  assert.equal(top.countable, true, 'contact with another fruit ends the incoming exemption');
  assert.ok(touching.overfillTimer > 0);
});

test('incoming fruit bumping each other overhead stay exempt; touching a countable fruit counts them', () => {
  const bumped = playing('incoming-bump');
  const cherry = place(bumped, 0, 180, RIM - 70, { countable: false });
  const strawberry = place(bumped, 1, 180 + 14 + 19 - 2, RIM - 70, { countable: false });
  engine.step(bumped, FIXED_DT);
  assert.equal(cherry.touched, false, 'incoming fruit touching incoming fruit does not count as touching the pile');
  assert.equal(strawberry.touched, false);
  assert.equal(cherry.countable, false);
  assert.equal(strawberry.countable, false);
  assert.equal(bumped.overfillTimer, 0);
  assertSane(bumped);

  const touched = playing('incoming-touch-countable');
  place(touched, 1, 200, RIM - 70); // settled countable fruit above the rim for the test
  const incoming = place(touched, 0, 200, RIM - 80, { countable: false });
  engine.step(touched, FIXED_DT);
  assert.equal(incoming.countable, true, 'touching a countable fruit ends the incoming exemption');
  assert.ok(touched.overfillTimer > 0);
});

test('merging two incoming fruit overhead keeps the newborn incoming; countable merges stay countable', () => {
  const incomingMerge = playing('incoming-merge');
  place(incomingMerge, 0, 180, RIM - 70, { countable: false });
  place(incomingMerge, 0, 208, RIM - 70, { countable: false });
  const events = engine.step(incomingMerge, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['merge']);
  assert.equal(incomingMerge.bodies.length, 1);
  assert.equal(incomingMerge.bodies[0].tier, 1);
  assert.equal(incomingMerge.bodies[0].countable, false, 'incoming + incoming merge stays incoming overhead');
  assert.equal(incomingMerge.overfillTimer, 0);

  const countableMerge = playing('countable-merge');
  place(countableMerge, 0, 180, RIM - 70);
  place(countableMerge, 0, 208, RIM - 70);
  const out = engine.step(countableMerge, FIXED_DT);
  assert.deepEqual(out.map((e) => e.type), ['merge']);
  assert.equal(countableMerge.bodies[0].countable, true);
  assert.ok(countableMerge.overfillTimer > 0, 'a countable merge above the rim keeps the timer running');
});

test('tilted-up gravity holds thrown fruit at the ceiling until the 1 s fallback counts them', () => {
  const state = autoPlaying('tilt-up-danger');
  state.spawnQueue = [state.spawnQueue[0]];
  engine.setTilt(state, 0, -1);
  engine.run(state, 0.4);
  assert.equal(state.bodies.length, 1);
  const body = state.bodies[0];
  assert.ok(body.y < RIM, 'fruit held high by upward gravity');
  assert.equal(body.countable, false, 'young thrown fruit is still exempt');
  assert.equal(state.overfillTimer, 0);
  engine.run(state, 0.8);
  assert.equal(body.countable, true, 'fallback makes the pinned fruit countable');
  assert.ok(state.overfillTimer > 0, 'pinned countable fruit starts the rot timer');
  assertSane(state);

  // The whole run then ends in game over if the player keeps everything pinned to the ceiling.
  engine.run(state, CONFIG.OVERFILL_GRACE + 1.0);
  assert.equal(state.status, 'over');
  assert.equal(state.overfillTimer, CONFIG.OVERFILL_GRACE);
});

test('overfill timer resets when the pile drops back below the rim', () => {
  const state = playing('reset');
  placeTower(state, tiers.MAX_TIER, 3);
  engine.run(state, 1.0);
  assert.ok(state.overfillTimer > 0.9);
  const top = state.bodies.reduce((best, body) => (body.y < best.y ? body : best), state.bodies[0]);
  state.bodies = state.bodies.filter((body) => body !== top);
  engine.step(state, FIXED_DT);
  assert.equal(state.overfillTimer, 0);
  assert.equal(engine.countOverfull(state), 0);
  assert.equal(state.status, 'playing');
});

test('pausing freezes the overfill timer and resumes where it left off', () => {
  const state = playing('pause-timer');
  placeTower(state, tiers.MAX_TIER, 3);
  engine.run(state, 1.0);
  const timerBefore = state.overfillTimer;
  assert.ok(engine.pause(state));
  engine.run(state, 10);
  engine.advance(state, 1);
  assert.equal(state.overfillTimer, timerBefore);
  assert.equal(state.status, 'paused');
  assert.ok(engine.resume(state));
  engine.run(state, CONFIG.OVERFILL_GRACE - timerBefore + 0.1);
  assert.equal(state.status, 'over');
});

test('addFruit validates its inputs and clamps inside the closed crate', () => {
  const state = playing('validate');
  assert.throws(() => engine.addFruit(state, -1, 224, 500), RangeError);
  assert.throws(() => engine.addFruit(state, tiers.COUNT, 224, 500), RangeError);
  assert.throws(() => engine.addFruit(state, 1.5, 224, 500), RangeError);
  assert.throws(() => engine.addFruit(state, '1', 224, 500), RangeError);
  assert.throws(() => engine.addFruit(state, 0, Number.NaN, 500), RangeError);
  assert.throws(() => engine.addFruit(state, 0, 224, Infinity), RangeError);
  const clamped = engine.addFruit(state, 0, -100, -1000);
  assert.ok(clamped.x >= WORLD.LEFT + clamped.r - EPS);
  assert.ok(clamped.y >= CEIL + clamped.r - EPS);
});

test('advance caps huge frame deltas while run is exact', () => {
  const capped = playing('advance');
  engine.advance(capped, 10);
  assert.ok(capped.time > 0 && capped.time <= CONFIG.MAX_FRAME_STEPS * FIXED_DT + EPS, `time ${capped.time}`);

  const exact = playing('advance');
  engine.run(exact, 1.0);
  assert.ok(Math.abs(exact.time - 1.0) < EPS);
  engine.run(exact, 1 / 240);
  assert.ok(Math.abs(exact.time - 1.0) < EPS, 'less than one fixed step is deferred');
  engine.step(exact, FIXED_DT);
  assert.ok(Math.abs(exact.time - (1.0 + FIXED_DT)) < EPS);
});

test('the overfill grace expires at exactly OVERFILL_GRACE simulated seconds', () => {
  const state = playing('exact-grace');
  placeTower(state, tiers.MAX_TIER, 3);
  const events = engine.run(state, CONFIG.OVERFILL_GRACE);
  assert.equal(state.status, 'over', 'run(state, OVERFILL_GRACE) must end the game, not stop one step short');
  assert.deepEqual(events.map((e) => e.type), ['gameover']);
  assert.equal(state.overfillTimer, CONFIG.OVERFILL_GRACE);
  assert.ok(Math.abs(state.overTime - CONFIG.OVERFILL_GRACE) < 1e-6, `overTime was ${state.overTime}`);
});

test('advance() at 120 Hz or 60 Hz matches exact run() over the same elapsed time', () => {
  function build() {
    const state = playing('advance-equals-run');
    const melon = tierOf('watermelon');
    const ext = engine.tierExtents(melon, 0);
    place(state, melon, 224, FLOOR - ext.maxY);
    const orange = tierOf('orange');
    const orangeR = tiers.LIST[orange].r;
    place(state, orange, 150, FLOOR - orangeR);
    place(state, orange, 330, FLOOR - orangeR);
    engine.setTilt(state, 0.35, -0.2);
    return state;
  }
  function core(state) {
    return {
      time: state.time,
      overfillTimer: state.overfillTimer,
      score: state.score,
      tiltX: state.tiltX,
      tiltY: state.tiltY,
      bodies: state.bodies.map((b) => [b.id, b.tier, b.x, b.y, b.vx, b.vy, b.angle, b.countable])
    };
  }
  const exact = build();
  engine.run(exact, 2.0);
  const at120 = build();
  for (let i = 0; i < 240; i++) engine.advance(at120, FIXED_DT);
  const at60 = build();
  for (let i = 0; i < 120; i++) engine.advance(at60, 1 / 60);
  assert.deepEqual(core(at120), core(exact));
  assert.deepEqual(core(at60), core(exact));
  assert.ok(Math.abs(at120.time - 2.0) < 1e-9);
});

test('a merge above the rim does not reset the overfill timer', () => {
  const state = playing('merge-over-rim');
  // Two countable Apples overlapping above the rim: they merge into a Pear that is still overfull.
  const apple = tierOf('apple');
  place(state, apple, WORLD.W / 2 - 60, RIM - 20);
  place(state, apple, WORLD.W / 2 + 60, RIM - 20);
  state.overfillTimer = 1.5;
  const events = engine.step(state, FIXED_DT);
  assert.deepEqual(events.map((e) => [e.type, e.tier]), [['merge', apple + 1]]);
  assert.equal(state.merges, 1);
  assert.equal(state.score, tiers.pointsFor(apple + 1));
  assert.ok(state.overfillTimer > 1.5, `timer continued from 1.5 to ${state.overfillTimer}`);
  assert.ok(engine.countOverfull(state) >= 1, 'the larger merged fruit is still countable and overhanging');
  assertSane(state);
});

test('a vertical merge that saves the pile resets the overfill timer', () => {
  const state = playing('vertical-save');
  // Bottom Cherry top sits 21 units below the rim; the touching top Cherry pokes 7 above it.
  place(state, 0, 224, RIM + 35);
  place(state, 0, 224, RIM + 7);
  state.overfillTimer = 1.5;
  const events = engine.step(state, FIXED_DT);
  assert.deepEqual(events.map((e) => [e.type, e.tier]), [['merge', 1]]);
  assert.equal(state.score, 1);
  assert.equal(state.bodies.length, 1);
  assert.equal(state.bodies[0].tier, 1);
  assert.ok(state.bodies[0].y - state.bodies[0].r >= RIM, 'Strawberry sits fully below the rim');
  assert.equal(state.overfillTimer, 0, 'the timer resets because nothing is overfull any more');
  assert.equal(state.status, 'playing');
});

test('the 1 s fallback makes an untouched, still-floating incoming fruit countable', () => {
  const state = playing('fallback');
  engine.setTilt(state, 0, -1);
  const body = engine.addFruit(state, 0, 240, CEIL + 100, { countable: false, vy: -400 });
  engine.run(state, CONFIG.ENTER_FALLBACK - 0.02);
  assert.equal(body.countable, false);
  assert.ok(body.y - body.r < RIM, 'pinned near the ceiling above the rim');
  engine.run(state, 0.04);
  assert.equal(body.countable, true);
  assert.ok(body.y - body.r < RIM, 'fallback fired before the rim check could');
  assert.equal(engine.countOverfull(state), 1);
  assert.ok(state.overfillTimer > 0);
});

test('throwing a batch onto a crate already packed near the ceiling stays sane and countable', () => {
  const state = playing('spawn-overlap');
  // Three top-tier Dragon fruits fill most of the crate height; the top one occupies the spawn zone.
  const tier = tiers.MAX_TIER;
  const ext = engine.tierExtents(tier, 0);
  const height = ext.maxY - ext.minY;
  const restY = FLOOR - ext.maxY;
  for (let row = 0; row < 2; row++) place(state, tier, WORLD.W / 2, restY - row * height);
  state.batches = 0;
  state.spawnQueue = [{ tier: 0, x: WORLD.W / 2, vx: 0, vy: 200, spin: 0 }];
  state.spawnTimer = 0;
  const events = engine.step(state, FIXED_DT);
  const spawn = events.find((e) => e.type === 'spawn');
  assert.ok(spawn);
  engine.run(state, 1.0);
  const dropped = state.bodies.find((b) => b.id === spawn.bodyId);
  assert.ok(dropped, 'spawned cherry still exists after being pushed out of the pile');
  assert.ok(dropped.x >= WORLD.LEFT + dropped.r - 0.05 && dropped.x <= WORLD.RIGHT - dropped.r + 0.05);
  assertSane(state);
});

test('early dump skips the countdown only when playing, no boss wave, and no spawns pending', () => {
  const ready = engine.createGame({ seed: 'dump-ready' });
  assert.deepEqual(engine.requestEarlyDump(ready), { type: 'reject', reason: 'not-playing' });

  const state = autoPlaying('dump');
  const spawnTimerBeforeReject = state.nextBatchTimer;
  assert.deepEqual(engine.requestEarlyDump(state), { type: 'reject', reason: 'spawning' }, 'batch 1 is still dropping');
  assert.equal(state.nextBatchTimer, spawnTimerBeforeReject, 'rejected dump leaves the countdown untouched');
  engine.run(state, 1.0);
  assert.equal(state.spawnQueue.length, 0);
  assert.equal(state.batches, 1);
  const before = state.nextBatchTimer;
  assert.ok(before > 1);
  assert.deepEqual(engine.requestEarlyDump(state), { type: 'dump' });
  assert.equal(state.nextBatchTimer, 0);
  const events = engine.step(state, FIXED_DT);
  const batch = events.find((e) => e.type === 'batch');
  assert.ok(batch);
  assert.equal(batch.index, 2);
  assert.equal(batch.boss, false);
  assert.equal(state.batches, 2);
  assert.ok(state.spawnQueue.length > 0);

  engine.run(state, 1.0);
  engine.pause(state);
  assert.deepEqual(engine.requestEarlyDump(state), { type: 'reject', reason: 'not-playing' });
  engine.resume(state);
  // Dumping through batch 5 starts the boss wave; further dumps are rejected while it is active.
  engine.run(state, 0.5);
  for (let expected = 3; expected <= 5; expected++) {
    engine.run(state, 1.0);
    assert.deepEqual(engine.requestEarlyDump(state), { type: 'dump' });
    engine.step(state, FIXED_DT);
    assert.equal(state.batches, expected);
  }
  assert.equal(state.bossActive, true);
  assert.equal(engine.forceNextBatch(state), null);
  engine.run(state, 1.0);
  assert.deepEqual(engine.requestEarlyDump(state), { type: 'reject', reason: 'boss' });
});

test('every fifth batch is a boss wave with far-apart fuse fruit inside the safe area', () => {
  const state = autoPlaying('boss-schedule');
  engine.run(state, 1.0);
  for (let batch = 2; batch <= 4; batch++) {
    assert.deepEqual(engine.requestEarlyDump(state), { type: 'dump' });
    const evs = engine.step(state, FIXED_DT);
    assert.equal(state.batches, batch);
    const be = evs.find((e) => e.type === 'batch');
    assert.equal(be.boss, false);
    engine.run(state, 0.9);
  }
  assert.deepEqual(engine.requestEarlyDump(state), { type: 'dump' });
  const events = engine.step(state, FIXED_DT);
  const batch = events.find((e) => e.type === 'batch');
  assert.equal(batch.index, 5);
  assert.equal(batch.boss, true);
  assert.equal(batch.bossRound, 1);
  assert.equal(batch.count, 2);
  assert.equal(state.bossRound, 1);
  assert.equal(state.bossActive, true);
  assert.equal(state.bossTotal, 2);
  assert.equal(state.bossRemaining, 2);
  assert.ok(Math.abs(state.bossTimer - (CONFIG.BOSS_TIME_LIMIT - FIXED_DT)) < 1e-9);
  const firstSpawn = events.find((e) => e.type === 'spawn' && e.boss);
  assert.ok(firstSpawn, 'the first fuse fruit spawns on the same step the wave is scheduled');
  assert.equal(state.spawnQueue.length, 1);
  const remaining = state.spawnQueue[0];
  assert.equal(remaining.boss, true);
  const r = tiers.LIST[CONFIG.BOSS_TIER].r;
  for (const spec of [firstSpawn, remaining]) {
    assert.equal(spec.tier, CONFIG.BOSS_TIER);
    assert.ok(spec.x >= WORLD.LEFT + r && spec.x <= WORLD.RIGHT - r);
    assert.ok(spec.y - r >= RIM && spec.y + r <= FLOOR);
  }
  assert.ok(Math.hypot(firstSpawn.x - remaining.x, firstSpawn.y - remaining.y) > r * 4, 'first two fuse fruit spawn far apart');

  // Countdown pauses while the boss wave is active; spawned boss fruit are inside the safe area.
  const timerBefore = state.nextBatchTimer;
  const spawned = [firstSpawn];
  let guard = 0;
  while (state.spawnQueue.length > 0 && guard++ < 500) {
    for (const ev of engine.step(state, FIXED_DT)) if (ev.type === 'spawn') spawned.push(ev);
  }
  assert.equal(spawned.length, 2);
  assert.ok(spawned.every((sp) => sp.boss === true));
  const countdownAfterSpawn = state.nextBatchTimer;
  for (let i = 0; i < 30; i++) engine.step(state, FIXED_DT);
  assert.equal(state.nextBatchTimer, countdownAfterSpawn, 'next batch countdown pauses during the boss wave');
  assert.ok(countdownAfterSpawn <= timerBefore);
  const bosses = state.bodies.filter((b) => b.boss);
  assert.equal(bosses.length, 2);
  for (const boss of bosses) {
    assert.equal(boss.tier, CONFIG.BOSS_TIER);
    const ext = engine.bodyExtents(boss);
    assert.ok(boss.y + ext.minY >= WORLD.TOP_Y - 0.05);
    assert.ok(boss.x + ext.minX >= WORLD.LEFT - 0.05 && boss.x + ext.maxX <= WORLD.RIGHT + 0.05);
  }
  // Boss waves scale 2, 4, 6, ... up to the cap, with a matching per-wave time limit.
  assert.equal(engine.bossCountFor(1), 2);
  assert.equal(engine.bossCountFor(2), 4);
  assert.equal(engine.bossCountFor(3), 6);
  assert.equal(engine.bossCountFor(999), CONFIG.BOSS_MAX_COUNT);
  assert.equal(engine.bossTimeForCount(2), CONFIG.BOSS_TIME_LIMIT);
  assert.equal(engine.bossTimeForCount(4), CONFIG.BOSS_TIME_LIMIT + 2 * CONFIG.BOSS_TIME_PER_FRUIT);
  assert.equal(engine.bossTimeForCount(12), CONFIG.BOSS_MAX_TIME);
  assert.equal(engine.bossTimeForCount(999), CONFIG.BOSS_MAX_TIME);
  assertSane(state);

  // Scheduling every boss round (2..12 fuse fruit) draws no RNG and places every fuse fruit
  // deterministically inside the safe area with clear spacing between neighbours.
  for (let round = 1; round <= engine.CONFIG.BOSS_MAX_COUNT / CONFIG.BOSS_COUNT_STEP; round++) {
    const s = engine.createGame({ seed: 'boss-layout-' + round });
    engine.start(s);
    s.spawnQueue = [];
    s.spawnTimer = 0;
    s.batches = (round + 1) * CONFIG.BOSS_EVERY_BATCHES - 1;
    s.nextBatchTimer = 0.001;
    s.bossRound = round - 1;
    const rngBefore = s.rngState;
    engine.step(s, 0.002);
    assert.equal(s.rngState, rngBefore, `boss round ${round} must not draw RNG`);
    assert.equal(s.bossRound, round);
    assert.equal(s.bossTotal, engine.bossCountFor(round));
    assert.equal(s.bossRemaining, s.bossTotal);
    assert.equal(s.bossTimeLimit, engine.bossTimeForCount(s.bossTotal));
    const first = s.bodies.find((b) => b.boss);
    const specs = [first, ...s.spawnQueue];
    assert.equal(specs.length, s.bossTotal);
    const r2 = tiers.LIST[CONFIG.BOSS_TIER].r;
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      assert.equal(sp.boss, true);
      assert.equal(sp.tier, CONFIG.BOSS_TIER);
      assert.ok(sp.x >= WORLD.LEFT + r2 && sp.x <= WORLD.RIGHT - r2, 'boss x inside crate');
      assert.ok(sp.y - r2 >= RIM && sp.y + r2 <= FLOOR, 'boss y below rot line and above floor');
      for (let j = i + 1; j < specs.length; j++) {
        const d = Math.hypot(specs[i].x - specs[j].x, specs[i].y - specs[j].y);
        assert.ok(d > r2 * 2 + 1, `round ${round} fuse fruit ${i}/${j} are separated (${d.toFixed(1)})`);
      }
    }
    assertSane(s);
  }
});

test('two touching fuse fruit annihilate instead of merging; clearing the wave awards the bonus and resumes batches', () => {
  const state = playing('boss-annihilate');
  state.batches = 5;
  state.bossRound = 1;
  state.bossActive = true;
  state.bossTotal = 2;
  state.bossRemaining = 2;
  state.bossTimeLimit = CONFIG.BOSS_TIME_LIMIT;
  state.bossTimer = 15;
  state.batchInterval = 8;
  state.nextBatchTimer = 3;
  const r = tiers.LIST[CONFIG.BOSS_TIER].r;
  const a = place(state, CONFIG.BOSS_TIER, 180, FLOOR - r, { boss: true });
  const b = place(state, CONFIG.BOSS_TIER, 180 + 2 * r, FLOOR - r, { boss: true });
  assert.equal(state.maxTier, 0, 'boss fruit do not count as ladder progress');
  const events = engine.step(state, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['annihilate', 'boss-clear']);
  assert.equal(state.bodies.length, 0);
  assert.equal(state.merges, 0, 'annihilation is not a merge');
  assert.equal(state.bossActive, false);
  assert.equal(state.bossRemaining, 0);
  assert.equal(state.bossTimer, 0);
  assert.equal(state.nextBatchTimer, state.batchInterval, 'next batch countdown restarts after the wave');
  assert.equal(state.score, CONFIG.BOSS_PAIR_POINTS + CONFIG.BOSS_CLEAR_BONUS);
  assert.deepEqual(events[0].bodyIds, [a.id, b.id]);
  assert.equal(events[0].gained, CONFIG.BOSS_PAIR_POINTS);
  assert.equal(events[1].bonus, CONFIG.BOSS_CLEAR_BONUS);
  assertSane(state);

  // A boss fruit never merges with a ladder fruit of the same tier index.
  const mixed = playing('boss-no-merge');
  mixed.batches = 5;
  mixed.bossRound = 1;
  mixed.bossActive = true;
  mixed.bossTotal = 4;
  mixed.bossRemaining = 4;
  mixed.bossTimer = 15;
  place(mixed, CONFIG.BOSS_TIER, 180, FLOOR - r);
  place(mixed, CONFIG.BOSS_TIER, 180 + 2 * r, FLOOR - r, { boss: true });
  const mixEvents = engine.step(mixed, FIXED_DT);
  assert.equal(mixEvents.some((e) => e.type === 'merge' || e.type === 'annihilate'), false);
  assert.equal(mixed.bodies.length, 2);
  assert.equal(mixed.score, 0);
  assert.equal(mixed.bossRemaining, 4);

  // Three touching fuse fruit consume only one pair per step; the third remains.
  const three = playing('boss-three');
  three.batches = 5;
  three.bossRound = 1;
  three.bossActive = true;
  three.bossTotal = 4;
  three.bossRemaining = 4;
  three.bossTimer = 15;
  for (const x of [150, 150 + 2 * r, 150 + 4 * r]) place(three, CONFIG.BOSS_TIER, x, FLOOR - r, { boss: true });
  const threeEvents = engine.step(three, FIXED_DT);
  assert.deepEqual(threeEvents.map((e) => e.type), ['annihilate']);
  assert.equal(three.bodies.length, 1);
  assert.equal(three.bodies[0].boss, true);
  assert.equal(three.bossRemaining, 2);
  assert.equal(three.bossActive, true);
  assertSane(three);
});

test('a boss wave that is not cleared before the timer expires ends the run with a boss failure', () => {
  const state = autoPlaying('boss-fail');
  state.batches = 4;
  state.nextBatchTimer = 0.01;
  const batchEvents = engine.run(state, 0.05);
  assert.ok(batchEvents.some((e) => e.type === 'batch' && e.boss === true));
  assert.equal(state.bossActive, true);
  const events = engine.run(state, CONFIG.BOSS_TIME_LIMIT + 0.5);
  assert.equal(state.status, 'over');
  assert.equal(state.overReason, 'boss');
  assert.equal(state.bossTimer, 0);
  assert.ok(events.some((e) => e.type === 'gameover' && e.reason === 'boss'));
  assert.ok(state.bossRemaining > 0);
  const frozen = JSON.stringify(state);
  assert.deepEqual(engine.run(state, 2), []);
  assert.equal(JSON.stringify(state), frozen);
  assert.equal(engine.requestEarlyDump(state).type, 'reject');
  assertSane(state);
});

test('pausing freezes the boss timer and resuming continues it', () => {
  const state = playing('boss-pause');
  state.batches = 5;
  state.bossRound = 1;
  state.bossActive = true;
  state.bossTotal = 2;
  state.bossRemaining = 2;
  state.bossTimeLimit = engine.bossTimeForCount(2);
  state.bossTimer = 12;
  engine.pause(state);
  const frozen = JSON.stringify(state);
  assert.deepEqual(engine.run(state, 5), []);
  assert.equal(JSON.stringify(state), frozen);
  assert.equal(state.bossTimer, 12);
  engine.resume(state);
  engine.run(state, 1);
  assert.ok(Math.abs(state.bossTimer - 11) < 1e-9);
  assert.equal(state.status, 'playing');
  assertSane(state);
});

test('four fuse fruit can annihilate as two pairs on the same step, and a same-step pair beats expiry', () => {
  const r = tiers.LIST[CONFIG.BOSS_TIER].r;
  const state = playing('boss-two-pairs');
  state.batches = 10;
  state.bossRound = 2;
  state.bossActive = true;
  state.bossTotal = 4;
  state.bossRemaining = 4;
  state.bossTimeLimit = engine.bossTimeForCount(4);
  state.bossTimer = 10;
  state.batchInterval = 8;
  const x0 = 110;
  for (const x of [x0, x0 + 2 * r, 260, 260 + 2 * r]) {
    engine.addBossFruit(state, x, FLOOR - r);
  }
  assert.equal(state.bodies.length, 4);
  const events = engine.step(state, FIXED_DT);
  assert.deepEqual(events.map((e) => e.type), ['annihilate', 'annihilate', 'boss-clear']);
  assert.equal(state.bodies.length, 0);
  assert.equal(state.bossRemaining, 0);
  assert.equal(state.bossActive, false);
  assert.equal(state.score, 2 * CONFIG.BOSS_PAIR_POINTS + CONFIG.BOSS_CLEAR_BONUS);
  assert.equal(state.nextBatchTimer, state.batchInterval);
  assertSane(state);

  // A pair that touches on the exact step the boss timer would expire still clears the wave.
  const lastStep = playing('boss-last-step');
  lastStep.batches = 5;
  lastStep.bossRound = 1;
  lastStep.bossActive = true;
  lastStep.bossTotal = 2;
  lastStep.bossRemaining = 2;
  lastStep.bossTimeLimit = engine.bossTimeForCount(2);
  lastStep.bossTimer = FIXED_DT / 2;
  const a = engine.addBossFruit(lastStep, 180, FLOOR - r);
  const b = engine.addBossFruit(lastStep, 180 + 2 * r, FLOOR - r);
  const evs = engine.step(lastStep, FIXED_DT);
  assert.ok(evs.some((e) => e.type === 'annihilate' && e.bodyIds.includes(a.id) && e.bodyIds.includes(b.id)));
  assert.ok(evs.some((e) => e.type === 'boss-clear'));
  assert.equal(lastStep.status, 'playing');
  assert.equal(lastStep.overReason, null);
  assert.equal(lastStep.bossActive, false);
  assertSane(lastStep);

  // Without a clearing pair the same timer expiry ends the run with overReason 'boss'.
  const expiry = playing('boss-expire-now');
  expiry.batches = 5;
  expiry.bossRound = 1;
  expiry.bossActive = true;
  expiry.bossTotal = 2;
  expiry.bossRemaining = 2;
  expiry.bossTimeLimit = engine.bossTimeForCount(2);
  expiry.bossTimer = FIXED_DT / 2;
  engine.addBossFruit(expiry, 180, FLOOR - r);
  const expiryEvents = engine.step(expiry, FIXED_DT);
  assert.ok(expiryEvents.some((e) => e.type === 'gameover' && e.reason === 'boss'));
  assert.equal(expiry.status, 'over');
  assert.equal(expiry.overReason, 'boss');
  assert.equal(expiry.bossTimer, 0);
  assertSane(expiry);
});

test('overfill during a boss wave ends the run as overfill, not a boss failure', () => {
  const state = playing('boss-overfill');
  state.batches = 5;
  state.bossRound = 1;
  state.bossActive = true;
  state.bossTotal = 2;
  state.bossRemaining = 2;
  state.bossTimeLimit = engine.bossTimeForCount(2);
  state.bossTimer = 15;
  // A three-Dragon tower pokes above the rim and drives the rot timer while the boss runs.
  placeTower(state, tiers.MAX_TIER, 3);
  let events = [];
  const steps = Math.ceil(CONFIG.OVERFILL_GRACE / FIXED_DT) + 2;
  for (let i = 0; i < steps && state.status === 'playing'; i++) {
    events = engine.step(state, FIXED_DT);
  }
  assert.equal(state.status, 'over');
  assert.equal(state.overReason, 'overfill');
  assert.ok(events.some((e) => e.type === 'gameover' && e.reason === 'overfill'));
  assert.equal(state.bossActive, true, 'the unfinished boss wave state stays consistent for sanity');
  assert.equal(state.bossRemaining, 2);
  const frozen = JSON.stringify(state);
  assert.deepEqual(engine.run(state, 2), []);
  assert.equal(JSON.stringify(state), frozen);
  assertSane(state);
});

test('debug-added fuse fruit annihilates physically while counted waves still track their own pairs; addBossFruit validates input', () => {
  assert.throws(() => engine.addBossFruit(playing('boss-add-bad'), Number.NaN, 500), /finite/);
  assert.throws(() => engine.addBossFruit(playing('boss-add-bad'), 200, Infinity), /finite/);
  const massState = playing('boss-mass');
  const normal = place(massState, 0, 100, 600);
  assert.equal(normal.mass, tiers.LIST[0].r * tiers.LIST[0].r, 'ordinary fruit mass is r²');
  const heavy = engine.addBossFruit(massState, 250, 500);
  assert.equal(heavy.mass, tiers.LIST[CONFIG.BOSS_TIER].r * tiers.LIST[CONFIG.BOSS_TIER].r * CONFIG.BOSS_MASS_SCALE, 'fuse fruit mass is BOSS_MASS_SCALE × r²');
  const state = playing('boss-add-physics');
  const r = tiers.LIST[CONFIG.BOSS_TIER].r;
  // One fuse fruit drops from just above the other, so natural gravity brings them together.
  engine.addBossFruit(state, 170, FLOOR - r);
  engine.addBossFruit(state, 170, FLOOR - 3 * r - 0.5);
  assert.equal(state.bossActive, false);
  assert.equal(state.bossRemaining, 0);
  let annihilated = null;
  for (let i = 0; i < 120 && !annihilated; i++) {
    for (const ev of engine.step(state, FIXED_DT)) if (ev.type === 'annihilate') annihilated = ev;
  }
  assert.ok(annihilated, 'two added fuse fruit annihilate through natural contact');
  assert.equal(state.score, CONFIG.BOSS_PAIR_POINTS);
  assert.equal(state.merges, 0);
  assert.equal(state.bodies.length, 0);
  assert.equal(state.bossActive, false, 'no wave was active, so there is no clear bonus or wave state change');
  assertSane(state);

  // With an active wave, the same natural falling contact clears the wave and pays the bonus.
  const wave = playing('boss-natural-clear');
  wave.batches = 5;
  wave.bossRound = 1;
  wave.bossActive = true;
  wave.bossTotal = 2;
  wave.bossRemaining = 2;
  wave.bossTimeLimit = engine.bossTimeForCount(2);
  wave.bossTimer = 15;
  wave.batchInterval = 8;
  engine.addBossFruit(wave, 170, FLOOR - r);
  engine.addBossFruit(wave, 170, FLOOR - 3 * r - 0.5);
  let cleared = false;
  for (let i = 0; i < 120 && !cleared; i++) {
    for (const ev of engine.step(wave, FIXED_DT)) if (ev.type === 'boss-clear') cleared = true;
  }
  assert.equal(cleared, true, 'natural fuse-fruit contact clears an active wave');
  assert.equal(wave.bossActive, false);
  assert.equal(wave.bossRemaining, 0);
  assert.equal(wave.score, CONFIG.BOSS_PAIR_POINTS + CONFIG.BOSS_CLEAR_BONUS);
  assert.equal(wave.nextBatchTimer, wave.batchInterval);
  assertSane(wave);
});

test('dense settled piles keep pair overlaps small and spin stops (solver regression)', () => {
  function maxPairOverlap(state) {
    let worst = 0;
    for (let i = 0; i < state.bodies.length; i++) {
      for (let j = i + 1; j < state.bodies.length; j++) {
        const ca = engine.bodyCircles(state.bodies[i]);
        const cb = engine.bodyCircles(state.bodies[j]);
        for (const a of ca) {
          for (const b of cb) {
            const overlap = a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y);
            if (overlap > worst) worst = overlap;
          }
        }
      }
    }
    return worst;
  }
  for (const seed of ['dense-a', 'dense-b']) {
    const state = playing(seed);
    const tiersUsed = [0, 1, 2, 3, 4, 1, 0];
    let added = 0;
    let guard = 0;
    while (state.status === 'playing' && added < 42 && guard++ < 500) {
      const tier = tiersUsed[added % tiersUsed.length];
      const ext = engine.tierExtents(tier, 0);
      const x = 80 + ((added * 67) % 288);
      const y = CEIL + CONFIG.SPAWN_TOP_PAD - ext.minY + (added % 3) * 34;
      engine.addFruit(state, tier, x, y, { vy: 120, countable: false });
      added++;
      engine.run(state, 0.18);
    }
    assert.equal(state.status, 'playing');
    engine.run(state, 3.0);
    assert.ok(state.bodies.length >= 15, `seed ${seed} has a dense pile (${state.bodies.length} bodies)`);
    const worst = maxPairOverlap(state);
    assert.ok(worst < 2.0, `seed ${seed} worst settled pair overlap was ${worst.toFixed(2)} world units`);
    let maxSpeed = 0;
    let maxSpin = 0;
    for (const b of state.bodies) {
      maxSpeed = Math.max(maxSpeed, Math.hypot(b.vx, b.vy));
      maxSpin = Math.max(maxSpin, Math.abs(b.spin));
    }
    assert.ok(maxSpeed < 60, `seed ${seed} pile was still moving at ${maxSpeed.toFixed(1)} u/s after 3 s`);
    assert.ok(maxSpin < 0.05, `seed ${seed} settled pile still spinning at ${maxSpin.toFixed(3)} rad/s`);
    const angles = state.bodies.map((b) => b.angle);
    engine.run(state, 0.5);
    let maxDrift = 0;
    for (let i = 0; i < state.bodies.length; i++) {
      let drift = Math.abs(state.bodies[i].angle - angles[i]);
      if (drift > Math.PI) drift = Math.PI * 2 - drift;
      if (drift > maxDrift) maxDrift = drift;
    }
    assert.ok(maxDrift < 0.05, `seed ${seed} settled fruit kept rotating by ${maxDrift.toFixed(3)} rad`);
    assertSane(state);
  }
});

test('long deterministic batch sessions terminate with a full crate and stay numerically sane', () => {
  for (const seed of ['session-a', 'session-b', 'session-c']) {
    const state = autoPlaying(seed);
    let steps = 0;
    const maxSteps = 120 * 300;
    while (state.status === 'playing' && steps < maxSteps) {
      engine.step(state, FIXED_DT);
      steps++;
      if (steps % 300 === 0) assertSane(state);
    }
    assert.equal(state.status, 'over', `seed ${seed} should end; time ${state.time}`);
    assert.ok(state.batches >= 5, `seed ${seed} saw ${state.batches} batches`);
    assert.ok(state.overReason === 'boss' || state.overReason === 'overfill');
    assert.ok(state.time < 300);
    assertSane(state);
    if (state.overReason === 'overfill') assert.equal(state.overfillTimer, CONFIG.OVERFILL_GRACE);
    else {
      assert.equal(state.bossTimer, 0);
      assert.ok(state.bossRound >= 1);
      assert.ok(state.bossRemaining > 0);
    }
  }
});

test('deterministic tilt scripts produce identical states', () => {
  function scripted(seed) {
    const state = autoPlaying(seed);
    const script = [
      [0, 1, 0],
      [1.2, -1, 0],
      [2.4, 0, -0.8],
      [3.6, 0.6, 0.8],
      [5.0, 0, 0],
      [7.0, -0.7, -0.5]
    ];
    for (const [at, tx, ty] of script) {
      engine.run(state, Math.max(0, at - state.time));
      engine.setTilt(state, tx, ty);
    }
    engine.run(state, 3);
    return state;
  }
  const a = scripted('scripted-seed');
  const b = scripted('scripted-seed');
  const c = scripted('scripted-seed-2');
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.ok(a.time > 8);
  assert.ok(a.batches >= 2);
  assertSane(a);
  assertSane(b);
});
