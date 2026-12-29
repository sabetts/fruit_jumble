import { engine, tiers, CONFIG, WORLD } from './load-engine.mjs';
import { createBot, BOT_VERSION, BOT_DECISION_STEPS } from './bot.mjs';

const MAX_RECORDED_PROBLEMS = 24;

export const EXPECTED_KEYS = Object.freeze([
  'status',
  'steps',
  'score',
  'batches',
  'bossRound',
  'merges',
  'maxTier',
  'overReason',
  'time',
  'stateHash'
]);

export function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

export function summarize(state) {
  return {
    status: state.status,
    score: state.score,
    batches: state.batches,
    bossRound: state.bossRound,
    bossRemaining: state.bossRemaining,
    merges: state.merges,
    maxTier: state.maxTier,
    maxTierName: tiers.LIST[state.maxTier].name,
    time: Number(state.time.toFixed(4)),
    bodies: state.bodies.length,
    overfillTimer: Number(state.overfillTimer.toFixed(4)),
    overReason: state.overReason
  };
}

/**
 * Stable fingerprint of the final simulation state, covering everything gameplay-relevant:
 * counters, timers, RNG/batch queue, tilt input, pending spawns and all body motion.
 * Cosmetic effects, wall-clock values and the DOM are not part of engine state.
 */
export function hashState(state) {
  const payload = {
    status: state.status,
    score: state.score,
    batches: state.batches,
    bossRound: state.bossRound,
    bossActive: state.bossActive ? 1 : 0,
    bossTotal: state.bossTotal,
    bossRemaining: state.bossRemaining,
    bossTimer: round6(state.bossTimer),
    bossTimeLimit: round6(state.bossTimeLimit),
    merges: state.merges,
    maxTier: state.maxTier,
    time: round6(state.time),
    overfillTimer: round6(state.overfillTimer),
    overTime: state.overTime === null || state.overTime === undefined ? null : round6(state.overTime),
    overReason: state.overReason || null,
    rngState: state.rngState,
    tiltX: round3(state.tiltX),
    tiltY: round3(state.tiltY),
    nextBatchTimer: round6(state.nextBatchTimer),
    batchInterval: round6(state.batchInterval),
    accumulator: round6(state.accumulator),
    nextId: state.nextId,
    spawnTimer: round6(state.spawnTimer),
    spawnQueue: state.spawnQueue.map((s) => [
      s.tier,
      round3(s.x),
      s.boss ? round3(s.y) : 0,
      round3(s.vx),
      round3(s.vy),
      round3(s.spin),
      s.boss ? 1 : 0
    ]),
    bodies: state.bodies.map((b) => [
      b.id,
      b.tier,
      round3(b.x),
      round3(b.y),
      round3(b.vx),
      round3(b.vy),
      round3(b.angle),
      round3(b.spin),
      b.boss ? 1 : 0,
      b.countable ? 1 : 0,
      b.touched ? 1 : 0,
      round6(b.age)
    ])
  };
  const text = JSON.stringify(payload);
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'cyrb53:' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

function normalizeMaxSteps(options) {
  const opts = options || {};
  if (opts.maxSteps !== undefined) {
    if (!Number.isInteger(opts.maxSteps) || opts.maxSteps < 1) {
      throw new Error('maxSteps must be a positive integer');
    }
    return opts.maxSteps;
  }
  if (opts.maxTime !== undefined) {
    if (!Number.isFinite(opts.maxTime) || opts.maxTime <= 0) {
      throw new Error('maxTime must be a finite number of seconds greater than 0');
    }
    return Math.max(1, Math.floor(opts.maxTime / CONFIG.FIXED_DT));
  }
  return 72000;
}

/**
 * Run a deterministic tilt-bot session, recording tilt changes as {step, tiltX, tiltY}.
 * An action scheduled at step N executes at the start of step N before physics advances.
 * Physics sanity covers every simulated step so a transient blip that heals before game over
 * still fails the run.
 */
export function recordBotRun(options) {
  const opts = options || {};
  const seed = opts.seed === undefined ? 'fixture' : String(opts.seed);
  if (!seed) throw new Error('seed must be a non-empty string');
  const maxSteps = normalizeMaxSteps(opts);
  if (opts.onAfterStep !== undefined && typeof opts.onAfterStep !== 'function') {
    throw new Error('onAfterStep must be a function');
  }
  const bot = createBot();
  const state = engine.createGame({ seed });
  engine.start(state);
  const actions = [];
  const problems = [];
  let step = 0;
  let lastTiltX = null;
  let lastTiltY = null;
  while (state.status === 'playing' && step < maxSteps) {
    if (step % BOT_DECISION_STEPS === 0) {
      const want = bot.chooseTilt(state);
      const tiltX = round3(want.x);
      const tiltY = round3(want.y);
      if (tiltX !== lastTiltX || tiltY !== lastTiltY) {
        engine.setTilt(state, tiltX, tiltY);
        actions.push({ step, tiltX, tiltY });
        lastTiltX = tiltX;
        lastTiltY = tiltY;
      }
    }
    engine.step(state, CONFIG.FIXED_DT);
    step++;
    if (typeof opts.onAfterStep === 'function') opts.onAfterStep(state, step);
    appendSanityProblems(state, step, problems);
  }
  appendSanityProblems(state, step, problems);
  return { state, actions, steps: step, botVersion: bot.version, problems };
}

function appendSanityProblems(state, step, problems) {
  if (problems.length >= MAX_RECORDED_PROBLEMS) return;
  for (const problem of checkStateSanity(state)) {
    const message = `step ${step}: ${problem}`;
    if (!problems.includes(message)) problems.push(message);
    if (problems.length >= MAX_RECORDED_PROBLEMS) break;
  }
}

/** Validate a fixture's shape before trusting anything in it. */
export function validateFixtureSchema(fixture) {
  const errors = [];
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) {
    return ['fixture must be a JSON object'];
  }
  if (fixture.version !== 1) errors.push('version must be 1');
  if (fixture.fixedDt !== '1/120') errors.push('fixedDt must be "1/120"');
  if (typeof fixture.seed !== 'string' || fixture.seed.length === 0) errors.push('seed must be a non-empty string');
  if (typeof fixture.bot !== 'string' || fixture.bot !== BOT_VERSION) errors.push(`bot must be "${BOT_VERSION}"`);
  if (typeof fixture.description !== 'string' || fixture.description.trim().length === 0) {
    errors.push('description must be a non-empty string');
  }
  const maxStepsValid = Number.isInteger(fixture.maxSteps) && fixture.maxSteps >= 1;
  if (!maxStepsValid) errors.push('maxSteps must be a positive integer');

  if (!Array.isArray(fixture.actions)) {
    errors.push('actions must be an array');
  } else {
    let previousStep = -1;
    for (let i = 0; i < fixture.actions.length; i++) {
      const action = fixture.actions[i];
      if (!action || typeof action !== 'object' || Array.isArray(action)) {
        errors.push(`actions[${i}] must be an object`);
        continue;
      }
      if (!Number.isInteger(action.step) || action.step < 0) {
        errors.push(`actions[${i}].step must be a non-negative integer`);
      } else {
        if (action.step < previousStep) errors.push(`actions[${i}].step is not sorted`);
        previousStep = action.step;
        if (maxStepsValid && action.step >= fixture.maxSteps) {
          errors.push(`actions[${i}].step is beyond maxSteps`);
        }
      }
      for (const key of ['tiltX', 'tiltY']) {
        if (!Number.isFinite(action[key])) errors.push(`actions[${i}].${key} must be a finite number`);
        else if (action[key] < -1 || action[key] > 1) errors.push(`actions[${i}].${key} must be between -1 and 1`);
      }
    }
  }

  const expected = fixture.expected;
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) {
    errors.push('expected must be an object');
  } else {
    for (const key of EXPECTED_KEYS) {
      if (!(key in expected)) errors.push(`expected.${key} is missing`);
    }
    for (const key of Object.keys(expected)) {
      if (!EXPECTED_KEYS.includes(key)) errors.push(`expected.${key} is not a known key`);
    }
    if ('status' in expected && expected.status !== 'over') {
      errors.push('expected.status must be "over" for a full-game fixture');
    }
    for (const key of ['steps', 'score', 'batches', 'bossRound', 'merges', 'maxTier']) {
      if (key in expected && (!Number.isInteger(expected[key]) || expected[key] < 0)) {
        errors.push(`expected.${key} must be a non-negative integer`);
      }
    }
    if ('time' in expected && (!Number.isFinite(expected.time) || expected.time <= 0)) {
      errors.push('expected.time must be a positive finite number');
    }
    if ('overReason' in expected && expected.overReason !== 'overfill' && expected.overReason !== 'boss') {
      errors.push('expected.overReason must be "overfill" or "boss"');
    }
    if ('stateHash' in expected && (typeof expected.stateHash !== 'string' || expected.stateHash.length === 0)) {
      errors.push('expected.stateHash must be a non-empty string');
    }
  }
  return errors;
}

function executeActions(fixture, options) {
  const opts = options || {};
  const state = engine.createGame({ seed: fixture.seed });
  engine.start(state);
  const actions = fixture.actions.slice().sort((a, b) => a.step - b.step);
  const maxSteps = fixture.maxSteps;
  const problems = [];
  let index = 0;
  let step = 0;
  while (state.status === 'playing' && step < maxSteps) {
    while (index < actions.length && actions[index].step === step) {
      const action = actions[index++];
      engine.setTilt(state, action.tiltX, action.tiltY);
    }
    engine.step(state, CONFIG.FIXED_DT);
    step++;
    if (typeof opts.onAfterStep === 'function') opts.onAfterStep(state, step);
    appendSanityProblems(state, step, problems);
  }
  appendSanityProblems(state, step, problems);
  return { state, steps: step, actionsRun: index, problems };
}

/** Replay an explicit action list from a schema-valid fixture. */
export function runActions(fixture, options) {
  const errors = validateFixtureSchema(fixture);
  if (errors.length > 0) throw new Error('invalid fixture: ' + errors.join('; '));
  return executeActions(fixture, options);
}

export function makeFixture(seed, options) {
  const opts = options || {};
  const fixtureSeed = seed === undefined ? '' : String(seed);
  if (!fixtureSeed) throw new Error('fixture seed must be a non-empty string');
  const maxTime = opts.maxTime === undefined ? 600 : opts.maxTime;
  if (!Number.isFinite(maxTime) || maxTime <= 0) {
    throw new Error('maxTime must be a finite number of seconds greater than 0');
  }
  const maxSteps = Math.floor(maxTime / CONFIG.FIXED_DT);
  const run = recordBotRun({ seed: fixtureSeed, maxSteps });
  if (run.state.status !== 'over') {
    throw new Error(`fixture did not finish within ${maxTime}s (status ${run.state.status}); increase --max-time`);
  }
  const problems = checkStateSanity(run.state);
  if (problems.length > 0 || run.problems.length > 0) {
    throw new Error('fixture run failed sanity checks: ' + [...run.problems, ...problems].join('; '));
  }
  const summary = summarize(run.state);
  return {
    version: 1,
    description: opts.description || `Tilt bot full game for seed "${fixtureSeed}"`,
    seed: fixtureSeed,
    bot: run.botVersion,
    fixedDt: '1/120',
    maxSteps,
    actions: run.actions,
    expected: {
      status: run.state.status,
      steps: run.steps,
      score: summary.score,
      batches: summary.batches,
      bossRound: summary.bossRound,
      merges: summary.merges,
      maxTier: summary.maxTier,
      overReason: summary.overReason,
      time: summary.time,
      stateHash: hashState(run.state)
    }
  };
}

export function verifyFixture(fixture, options) {
  const schemaErrors = validateFixtureSchema(fixture);
  if (schemaErrors.length > 0) {
    return { ok: false, schemaErrors, mismatches: [], actual: null, expected: fixture && fixture.expected, errors: schemaErrors };
  }
  let run;
  try {
    run = executeActions(fixture, options);
  } catch (error) {
    const message = 'run error: ' + (error && error.message ? error.message : String(error));
    return { ok: false, schemaErrors: [], mismatches: [{ key: 'run', expected: 'completed', actual: message }], actual: null, expected: fixture.expected };
  }
  const summary = summarize(run.state);
  const actual = {
    status: run.state.status,
    steps: run.steps,
    score: summary.score,
    batches: summary.batches,
    bossRound: summary.bossRound,
    merges: summary.merges,
    maxTier: summary.maxTier,
    overReason: summary.overReason,
    time: summary.time,
    stateHash: hashState(run.state)
  };
  const expected = fixture.expected;
  const mismatches = [];
  for (const key of EXPECTED_KEYS) {
    if (actual[key] !== expected[key]) {
      mismatches.push({ key, expected: expected[key], actual: actual[key] });
    }
  }
  if (run.actionsRun !== fixture.actions.length) {
    mismatches.push({ key: 'actionsRun', expected: fixture.actions.length, actual: run.actionsRun });
  }
  if (run.problems.length > 0) {
    mismatches.push({ key: 'runtimeSanity', expected: 'clean', actual: run.problems.join('; ') });
  }
  return { ok: mismatches.length === 0, schemaErrors: [], mismatches, actual, expected, summary, run };
}

/** Final-state physics sanity check used by the simulator and fixture builder. */
export function checkStateSanity(state) {
  const problems = [];
  if (!state || typeof state !== 'object') return ['state is missing'];
  if (!Array.isArray(state.bodies)) return ['state.bodies is not an array'];
  if (!Number.isInteger(state.maxTier) || state.maxTier < 0 || state.maxTier > tiers.MAX_TIER) {
    problems.push('maxTier out of range');
  }
  const seenIds = new Set();
  for (const b of state.bodies) {
    if (!Number.isInteger(b.id) || b.id < 1) problems.push(`body ${b.id} has invalid id`);
    else if (seenIds.has(b.id)) problems.push(`body ${b.id} has duplicate id`);
    else seenIds.add(b.id);
    if (typeof b.boss !== 'boolean') problems.push(`body ${b.id} has invalid boss flag`);
    if (!Number.isInteger(b.tier) || b.tier < 0 || b.tier >= tiers.COUNT) {
      problems.push(`body ${b.id} has invalid tier`);
    } else if (b.boss && b.tier !== CONFIG.BOSS_TIER) {
      problems.push(`boss body ${b.id} has wrong tier ${b.tier}`);
    } else if (!b.boss && Number.isInteger(state.maxTier) && b.tier > state.maxTier) {
      problems.push(`body ${b.id} tier ${b.tier} exceeds maxTier ${state.maxTier}`);
    }
    for (const key of ['x', 'y', 'vx', 'vy', 'angle', 'spin', 'r', 'mass', 'age']) {
      if (!Number.isFinite(b[key])) problems.push(`body ${b.id} has non-finite ${key}`);
    }
    if (Number.isFinite(b.age) && b.age < 0) problems.push(`body ${b.id} has negative age`);
    if (Math.abs(b.spin) > CONFIG.MAX_SPIN + 1e-6) problems.push(`body ${b.id} spin exceeds MAX_SPIN`);
    if (!Number.isInteger(b.tier) || b.tier < 0 || b.tier >= tiers.COUNT) continue;
    const ext = engine.bodyExtents(b);
    if (b.x + ext.minX < WORLD.LEFT - 0.05) problems.push(`body ${b.id} crosses left wall`);
    if (b.x + ext.maxX > WORLD.RIGHT + 0.05) problems.push(`body ${b.id} crosses right wall`);
    if (b.y + ext.minY < WORLD.TOP_Y - 0.05) problems.push(`body ${b.id} crosses ceiling`);
    if (b.y + ext.maxY > WORLD.FLOOR_Y + 0.05) problems.push(`body ${b.id} sinks through floor`);
  }
  if (!Array.isArray(state.spawnQueue)) problems.push('spawnQueue is not an array');
  else {
    for (const spec of state.spawnQueue) {
      for (const key of ['x', 'vx', 'vy', 'spin']) {
        if (!Number.isFinite(spec[key])) problems.push(`spawn spec has non-finite ${key}`);
      }
      if (spec.boss !== undefined && typeof spec.boss !== 'boolean') {
        problems.push('spawn spec has invalid boss flag');
        continue;
      }
      if (spec.boss === true) {
        if (spec.tier !== CONFIG.BOSS_TIER) problems.push('boss spawn spec has wrong tier');
        if (spec.vx !== 0 || spec.vy !== 0 || spec.spin !== 0) problems.push('boss spawn spec must have zero velocity/spin');
        const ext = engine.tierExtents(CONFIG.BOSS_TIER, 0);
        if (!Number.isFinite(spec.y)) problems.push('boss spawn spec has non-finite y');
        else if (spec.y < WORLD.TOP_Y - ext.minY - 1e-6 || spec.y > WORLD.FLOOR_Y - ext.maxY + 1e-6) {
          problems.push('boss spawn spec y out of bounds');
        }
        if (Number.isFinite(spec.x) && (spec.x < WORLD.LEFT - ext.minX - 1e-6 || spec.x > WORLD.RIGHT - ext.maxX + 1e-6)) {
          problems.push('spawn spec x out of bounds');
        }
        continue;
      }
      if (!Number.isInteger(spec.tier) || spec.tier < 0 || spec.tier >= tiers.DROPPABLE_COUNT) {
        problems.push('spawn spec has invalid tier');
        continue;
      }
      const ext = engine.tierExtents(spec.tier, 0);
      const minX = WORLD.LEFT - ext.minX + CONFIG.SPAWN_SIDE_PAD;
      const maxX = WORLD.RIGHT - ext.maxX - CONFIG.SPAWN_SIDE_PAD;
      if (Number.isFinite(spec.x) && (spec.x < minX - 1e-6 || spec.x > maxX + 1e-6)) {
        problems.push('spawn spec x out of bounds');
      }
      if (Number.isFinite(spec.vy) && (spec.vy < CONFIG.SPAWN_VY_MIN - 1e-6 || spec.vy > CONFIG.SPAWN_VY_MAX + 1e-6)) {
        problems.push('spawn spec vy out of range');
      }
      if (Number.isFinite(spec.vx) && Math.abs(spec.vx) > CONFIG.SPAWN_VX_JITTER + 1e-6) {
        problems.push('spawn spec vx out of range');
      }
      if (Number.isFinite(spec.spin) && Math.abs(spec.spin) > CONFIG.SPAWN_SPIN_JITTER + 1e-6) {
        problems.push('spawn spec spin out of range');
      }
    }
  }
  for (const key of ['tiltX', 'tiltY']) {
    if (!Number.isFinite(state[key]) || state[key] < -1 - 1e-9 || state[key] > 1 + 1e-9) {
      problems.push(`${key} out of range`);
    }
  }
  if (!Number.isFinite(state.score) || !Number.isFinite(state.time)) problems.push('non-finite clock/score');
  if (!Number.isInteger(state.bossRound) || state.bossRound < 0) problems.push('bossRound out of range');
  if (typeof state.bossActive !== 'boolean') problems.push('bossActive is not a boolean');
  if (!Number.isInteger(state.bossTotal) || state.bossTotal < 0) problems.push('bossTotal out of range');
  else if (Number.isInteger(state.bossRound) && state.bossRound > 0 && state.bossTotal !== engine.bossCountFor(state.bossRound)) {
    problems.push('bossTotal does not match bossRound');
  }
  if (!Number.isInteger(state.bossRemaining) || state.bossRemaining < 0 || state.bossRemaining > state.bossTotal) {
    problems.push('bossRemaining out of range');
  }
  const maxBossTime = Number.isFinite(state.bossTimeLimit) && state.bossTimeLimit > 0 ? state.bossTimeLimit : CONFIG.BOSS_MAX_TIME;
  if (!Number.isFinite(state.bossTimer) || state.bossTimer < 0 || state.bossTimer > maxBossTime + 1e-6) {
    problems.push('boss timer out of range');
  }
  if (!Number.isFinite(state.bossTimeLimit) || state.bossTimeLimit < 0) problems.push('bossTimeLimit out of range');
  else if (state.bossRound > 0) {
    const expectedLimit = engine.bossTimeForCount(Number.isInteger(state.bossTotal) ? state.bossTotal : 0);
    if (Number.isInteger(state.bossRemaining) && state.bossRemaining >= 0 && state.bossTimeLimit !== expectedLimit) {
      problems.push('bossTimeLimit invalid');
    }
  } else if (state.bossTimeLimit !== 0) {
    problems.push('bossTimeLimit invalid');
  }
  if (typeof state.bossActive === 'boolean' && state.bossActive !== (state.bossRemaining > 0)) {
    problems.push('bossActive disagrees with bossRemaining');
  }
  if (state.overReason !== null && state.overReason !== 'overfill' && state.overReason !== 'boss') {
    problems.push('overReason invalid');
  }
  if (!Number.isFinite(state.nextBatchTimer)) problems.push('non-finite next batch timer');
  if (!Number.isFinite(state.spawnTimer)) problems.push('non-finite spawn timer');
  if (state.overTime !== null && state.overTime !== undefined && (!Number.isFinite(state.overTime) || state.overTime < 0)) {
    problems.push('invalid overTime');
  }
  if (!Number.isFinite(state.overfillTimer) || state.overfillTimer < 0 || state.overfillTimer > CONFIG.OVERFILL_GRACE + 1e-6) {
    problems.push('overfill timer out of range');
  }
  return problems;
}
