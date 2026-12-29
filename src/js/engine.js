(function (global) {
  'use strict';

  const FJ = (global.FruitJumble = global.FruitJumble || {});
  const tiers = FJ.tiers;
  const rng = FJ.rng;

  /**
   * Fruit Jumble's deterministic 2D physics + merge + batch rules.
   * Everything here is plain data and fixed-timestep simulation: no DOM, no canvas,
   * no wall clock and no Math.random. The browser loop, tools and tests all share it.
   */

  const FIXED_DT = 1 / 120;

  const CONFIG = Object.freeze({
    FIXED_DT,
    GRAVITY: 2100,
    // Tilt control: tiltX rolls gravity sideways up to ±60°, tiltY pitches it from steep
    // down (+1) through neutral (0) to straight up (-1). The mapping is continuous everywhere.
    TILT_ROLL: Math.PI / 3,
    TILT_PITCH_GAIN: 1.5,
    TILT_LIMIT: 1,
    SOLVER_ITERATIONS: 24,
    POSITION_CORRECTION: 0.9,
    SLOP: 0.05,
    RESTITUTION: 0.08,
    FLOOR_RESTITUTION: 0.38,
    FRUIT_RESTITUTION: 0.3,
    BOUNCE_THRESHOLD: 110,
    FRICTION: 0.22,
    AIR_DRAG: 0.12,
    SPIN_DRAG: 6,
    MAX_SPIN: 12,
    SPIN_CONTACT_THRESHOLD: 40,
    SPIN_ROLL_DEADZONE: 4,
    WALL_RESTITUTION: 0.12,
    CONTACT_EPSILON: 0.02,
    ENTER_FALLBACK: 1.0,
    BATCH_BASE_INTERVAL: 9.5,
    BATCH_MIN_INTERVAL: 4.5,
    BATCH_INTERVAL_DECAY: 0.3,
    BATCH_BASE_SIZE: 8,
    BATCH_SIZE_STEP_EVERY: 3,
    BATCH_MAX_SIZE: 14,
    BOSS_EVERY_BATCHES: 5,
    BOSS_BASE_COUNT: 2,
    BOSS_COUNT_STEP: 2,
    BOSS_MAX_COUNT: 12,
    BOSS_TIME_LIMIT: 20,
    BOSS_TIME_PER_FRUIT: 1.5,
    BOSS_MAX_TIME: 35,
    BOSS_PAIR_POINTS: 25,
    BOSS_CLEAR_BONUS: 50,
    BOSS_TIER: 3,
    BOSS_MASS_SCALE: 20,
    BOSS_RING_RY: 150,
    BOSS_RING_PAD: 6,
    SPAWN_STAGGER: 0.085,
    SPAWN_VY_MIN: 120,
    SPAWN_VY_MAX: 420,
    SPAWN_VX_JITTER: 140,
    SPAWN_SPIN_JITTER: 5,
    SPAWN_TOP_PAD: 4,
    SPAWN_SIDE_PAD: 6,
    MERGE_POP: 230,
    MERGE_BLAST_REACH: 60,
    MERGE_BLAST_IMPULSE: 230,
    OVERFILL_GRACE: 2.5,
    MAX_FRAME_DT: 0.1,
    MAX_FRAME_STEPS: 12
  });

  const WORLD = Object.freeze({
    W: 448,
    H: 772,
    LEFT: 42,
    RIGHT: 406,
    TOP_Y: 24,
    RIM_Y: 178,
    FLOOR_Y: 730
  });

  const ENGINE_VERSION = 1;
  const TAU = Math.PI * 2;

  function clamp(value, lo, hi) {
    return value < lo ? lo : value > hi ? hi : value;
  }

  function wrapAngle(angle) {
    let a = angle % TAU;
    if (a > Math.PI) a -= TAU;
    else if (a <= -Math.PI) a += TAU;
    return a;
  }

  /** Circular mean of two wrapped angles; opposite angles get a deterministic 90° offset. */
  function mergeAngles(a, b) {
    const sx = Math.sin(a) + Math.sin(b);
    const sy = Math.cos(a) + Math.cos(b);
    if (Math.hypot(sx, sy) < 1e-9) return wrapAngle(a + Math.PI / 2);
    return wrapAngle(Math.atan2(sx, sy));
  }

  function bodyMass(radius) {
    return radius * radius;
  }

  const SIMPLE_TIER = tiers.SHAPES.map(
    (shape, i) => shape.length === 1 && shape[0].x === 0 && shape[0].y === 0 && shape[0].r === tiers.LIST[i].r
  );

  /** Rotated collision circles and AABB extents (relative to body center) for a tier/angle. */
  function shapeFrame(tierIndex, angle) {
    const shape = tiers.SHAPES[tierIndex];
    if (SIMPLE_TIER[tierIndex]) {
      const r = shape[0].r;
      return { circles: shape, minX: -r, maxX: r, minY: -r, maxY: r, radius: r };
    }
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const circles = new Array(shape.length);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let radius = 0;
    for (let i = 0; i < shape.length; i++) {
      const c = shape[i];
      const ox = c.x * cos - c.y * sin;
      const oy = c.x * sin + c.y * cos;
      circles[i] = { x: ox, y: oy, r: c.r };
      if (ox - c.r < minX) minX = ox - c.r;
      if (ox + c.r > maxX) maxX = ox + c.r;
      if (oy - c.r < minY) minY = oy - c.r;
      if (oy + c.r > maxY) maxY = oy + c.r;
      const reach = Math.sqrt(ox * ox + oy * oy) + c.r;
      if (reach > radius) radius = reach;
    }
    return { circles, minX, maxX, minY, maxY, radius };
  }

  function bodyFrame(body) {
    return shapeFrame(body.tier, body.angle);
  }

  function tierFrame(tierIndex, angle) {
    return SIMPLE_TIER[tierIndex] ? null : shapeFrame(tierIndex, angle);
  }

  function tierExtents(tierIndex, angle) {
    if (SIMPLE_TIER[tierIndex]) {
      const r = tiers.LIST[tierIndex].r;
      return { minX: -r, maxX: r, minY: -r, maxY: r };
    }
    const f = shapeFrame(tierIndex, angle || 0);
    return { minX: f.minX, maxX: f.maxX, minY: f.minY, maxY: f.maxY };
  }

  function bodyExtents(body) {
    if (SIMPLE_TIER[body.tier]) {
      return { minX: -body.r, maxX: body.r, minY: -body.r, maxY: body.r };
    }
    const f = bodyFrame(body);
    return { minX: f.minX, maxX: f.maxX, minY: f.minY, maxY: f.maxY };
  }

  function bodyTopY(body) {
    if (SIMPLE_TIER[body.tier]) return body.y - body.r;
    return body.y + shapeFrame(body.tier, body.angle).minY;
  }

  /** World-space collision circles for a body (used by tests, tools and silhouette checks). */
  function bodyCircles(body) {
    if (SIMPLE_TIER[body.tier]) return [{ x: body.x, y: body.y, r: body.r }];
    const f = bodyFrame(body);
    const out = new Array(f.circles.length);
    for (let i = 0; i < f.circles.length; i++) {
      const c = f.circles[i];
      out[i] = { x: body.x + c.x, y: body.y + c.y, r: c.r };
    }
    return out;
  }

  function drawTier(state) {
    return rng.pickWeighted(state, tiers.WEIGHTS);
  }

  function batchIntervalFor(batchIndex) {
    const idx = Math.max(1, Math.floor(Number(batchIndex) || 1));
    return Math.max(CONFIG.BATCH_MIN_INTERVAL, CONFIG.BATCH_BASE_INTERVAL - (idx - 1) * CONFIG.BATCH_INTERVAL_DECAY);
  }

  function batchSizeFor(batchIndex) {
    const idx = Math.max(1, Math.floor(Number(batchIndex) || 1));
    return Math.min(CONFIG.BATCH_MAX_SIZE, CONFIG.BATCH_BASE_SIZE + Math.floor((idx - 1) / CONFIG.BATCH_SIZE_STEP_EVERY));
  }

  function clampTiltValue(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 0;
    return clamp(num, -CONFIG.TILT_LIMIT, CONFIG.TILT_LIMIT);
  }

  /** Set the tilt input vector (each axis in [-1, 1]). (0, 0) is straight-down gravity. */
  function setTilt(state, x, y) {
    state.tiltX = clampTiltValue(x === undefined ? 0 : x);
    state.tiltY = clampTiltValue(y === undefined ? 0 : y);
    return { x: state.tiltX, y: state.tiltY };
  }

  /**
   * Unit gravity direction for a tilt vector. Roll (tiltX) swings gravity sideways up to
   * ±60°; pitch (tiltY) makes it steeper (+) or lifts it toward the top of the world (-).
   */
  function gravityDir(tiltX, tiltY) {
    const tx = clampTiltValue(tiltX === undefined ? 0 : tiltX);
    const ty = clampTiltValue(tiltY === undefined ? 0 : tiltY);
    const roll = tx * CONFIG.TILT_ROLL;
    const gx = Math.sin(roll);
    const gy = Math.cos(roll) * (1 + ty * CONFIG.TILT_PITCH_GAIN);
    const len = Math.hypot(gx, gy) || 1;
    return { x: gx / len, y: gy / len };
  }

  function makeBody(state, tierIndex, x, y, options) {
    const opts = options || {};
    const radius = tiers.LIST[tierIndex].r;
    return {
      id: state.nextId++,
      tier: tierIndex,
      r: radius,
      x,
      y,
      vx: opts.vx || 0,
      vy: opts.vy || 0,
      angle: wrapAngle(opts.angle || 0),
      spin: clampSpin(opts.spin || 0),
      mass: opts.boss ? bodyMass(radius) * CONFIG.BOSS_MASS_SCALE : bodyMass(radius),
      boss: !!opts.boss,
      countable: opts.countable !== false,
      touched: false,
      age: opts.age || 0
    };
  }

  function clampBodyToWorld(body) {
    const ext = bodyExtents(body);
    body.x = clamp(body.x, WORLD.LEFT - ext.minX, WORLD.RIGHT - ext.maxX);
    body.y = clamp(body.y, WORLD.TOP_Y - ext.minY, WORLD.FLOOR_Y - ext.maxY);
  }

  function drawBatchSpec(state) {
    const tierIndex = drawTier(state);
    const ext = tierExtents(tierIndex, 0);
    const minX = WORLD.LEFT - ext.minX + CONFIG.SPAWN_SIDE_PAD;
    const maxX = WORLD.RIGHT - ext.maxX - CONFIG.SPAWN_SIDE_PAD;
    const x = minX + rng.next(state) * (maxX - minX);
    const vy = CONFIG.SPAWN_VY_MIN + rng.next(state) * (CONFIG.SPAWN_VY_MAX - CONFIG.SPAWN_VY_MIN);
    const vx = (rng.next(state) * 2 - 1) * CONFIG.SPAWN_VX_JITTER;
    const spin = (rng.next(state) * 2 - 1) * CONFIG.SPAWN_SPIN_JITTER;
    return { tier: tierIndex, x, vx, vy, spin };
  }

  function bossCountFor(round) {
    const r = Math.max(1, Math.floor(Number(round) || 1));
    return Math.min(CONFIG.BOSS_MAX_COUNT, CONFIG.BOSS_BASE_COUNT + (r - 1) * CONFIG.BOSS_COUNT_STEP);
  }

  function bossTimeForCount(count) {
    const extra = Math.max(0, Math.floor(Number(count) || 0) - CONFIG.BOSS_BASE_COUNT);
    return Math.min(CONFIG.BOSS_MAX_TIME, CONFIG.BOSS_TIME_LIMIT + extra * CONFIG.BOSS_TIME_PER_FRUIT);
  }

  /** Special fuse fruit spawn around an ellipse inside the safe crate area, all far apart. */
  function drawBossSpecs(count) {
    const radius = tiers.LIST[CONFIG.BOSS_TIER].r;
    const pad = CONFIG.BOSS_RING_PAD;
    const rx = (WORLD.RIGHT - WORLD.LEFT) / 2 - radius - pad;
    const ry = CONFIG.BOSS_RING_RY;
    const cx = WORLD.W / 2;
    const cy = WORLD.RIM_Y + pad + radius + ry;
    const specs = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU;
      specs.push({
        tier: CONFIG.BOSS_TIER,
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
        vx: 0,
        vy: 0,
        spin: 0,
        boss: true
      });
    }
    return specs;
  }

  /** Schedule a batch (or boss wave) immediately: draw all specs and reset the next-batch timer. */
  function scheduleBatch(state) {
    state.batches++;
    const interval = batchIntervalFor(state.batches);
    state.batchInterval = interval;
    state.nextBatchTimer = interval;
    state.spawnQueue = [];
    state.spawnTimer = 0;
    const isBoss = state.batches % CONFIG.BOSS_EVERY_BATCHES === 0;
    if (isBoss) {
      state.bossRound++;
      const bossCount = bossCountFor(state.bossRound);
      state.bossActive = true;
      state.bossTotal = bossCount;
      state.bossRemaining = bossCount;
      const timeLimit = bossTimeForCount(bossCount);
      state.bossTimeLimit = timeLimit;
      state.bossTimer = timeLimit;
      state.spawnQueue = drawBossSpecs(bossCount);
      return { index: state.batches, count: bossCount, interval, boss: true, bossRound: state.bossRound };
    }
    const count = batchSizeFor(state.batches);
    for (let i = 0; i < count; i++) state.spawnQueue.push(drawBatchSpec(state));
    return { index: state.batches, count, interval, boss: false, bossRound: state.bossRound };
  }

  function forceNextBatch(state) {
    if (state.status !== 'playing' || state.bossActive) return null;
    return scheduleBatch(state);
  }

  /** Player-triggered early batch dump: skip the remaining countdown on the next fixed step. */
  function requestEarlyDump(state) {
    if (state.status !== 'playing') return { type: 'reject', reason: 'not-playing' };
    if (state.bossActive) return { type: 'reject', reason: 'boss' };
    if (state.spawnQueue.length > 0) return { type: 'reject', reason: 'spawning' };
    state.nextBatchTimer = 0;
    return { type: 'dump' };
  }

  function createGame(seedOrOptions) {
    const options = seedOrOptions && typeof seedOrOptions === 'object' ? seedOrOptions : { seed: seedOrOptions };
    const seed = options.seed === undefined ? 'fruit-jumble' : options.seed;
    return {
      version: ENGINE_VERSION,
      seed,
      rngState: rng.hashSeed(seed),
      status: 'ready',
      time: 0,
      score: 0,
      batches: 0,
      merges: 0,
      maxTier: 0,
      bodies: [],
      nextId: 1,
      tiltX: 0,
      tiltY: 0,
      nextBatchTimer: 0,
      batchInterval: 0,
      spawnQueue: [],
      spawnTimer: 0,
      overfillTimer: 0,
      overTime: null,
      overReason: null,
      bossRound: 0,
      bossActive: false,
      bossTotal: 0,
      bossRemaining: 0,
      bossTimer: 0,
      bossTimeLimit: 0,
      accumulator: 0
    };
  }

  function start(state) {
    if (state.status !== 'ready') return false;
    state.status = 'playing';
    state.accumulator = 0;
    if (state.batches === 0) scheduleBatch(state);
    return true;
  }

  function pause(state) {
    if (state.status !== 'playing') return false;
    state.status = 'paused';
    return true;
  }

  function resume(state) {
    if (state.status !== 'paused') return false;
    state.status = 'playing';
    state.accumulator = 0;
    return true;
  }

  function togglePause(state) {
    if (state.status === 'playing') return pause(state) ? 'paused' : null;
    if (state.status === 'paused') return resume(state) ? 'playing' : null;
    return null;
  }

  /**
   * Add a fruit directly. Used by debug tools, tests and fixtures; regular play only
   * creates fruit through batch spawns and merges.
   */
  function addFruit(state, tierIndex, x, y, options) {
    if (typeof tierIndex !== 'number' || !Number.isInteger(tierIndex) || tierIndex < 0 || tierIndex >= tiers.COUNT) {
      throw new RangeError('addFruit: invalid tier ' + tierIndex);
    }
    const t = tierIndex;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError('addFruit: x and y must be finite');
    }
    const body = makeBody(state, t, x, y, options || {});
    clampBodyToWorld(body);
    state.bodies.push(body);
    if (!body.boss && t > state.maxTier) state.maxTier = t;
    return body;
  }

  /** Add a special fuse/boss fruit directly (debug/tests); regular play spawns them in boss waves. */
  function addBossFruit(state, x, y, options) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError('addBossFruit: x and y must be finite');
    }
    const opts = options || {};
    const body = makeBody(state, CONFIG.BOSS_TIER, x, y, {
      ...opts,
      boss: true,
      countable: opts.countable !== false
    });
    clampBodyToWorld(body);
    state.bodies.push(body);
    return body;
  }

  function clampSpin(spin) {
    return clamp(spin, -CONFIG.MAX_SPIN, CONFIG.MAX_SPIN);
  }

  /**
   * Fruit-vs-fruit contacts only impart spin when the tangential slip is significant; otherwise
   * resting-pile micro-jitter would keep feeding spin and fruit would rotate indefinitely.
   */
  function nudgeSpin(a, b, tx, ty) {
    const vt = (b.vx - a.vx) * tx + (b.vy - a.vy) * ty;
    if (Math.abs(vt) < CONFIG.SPIN_CONTACT_THRESHOLD) return;
    a.spin = clampSpin(a.spin - (vt / a.r) * 0.035);
    b.spin = clampSpin(b.spin + (vt / b.r) * 0.035);
  }

  /** Reflect a body off a wall with inward unit normal (nx, ny). */
  function reflectWall(body, nx, ny, restitution) {
    const vn = body.vx * nx + body.vy * ny;
    if (vn >= 0) return;
    const speed = -vn;
    const normalDelta = (1 + (speed > CONFIG.BOUNCE_THRESHOLD ? restitution : 0)) * speed;
    body.vx += nx * normalDelta;
    body.vy += ny * normalDelta;
    const tx = -ny;
    const ty = nx;
    const vt = body.vx * tx + body.vy * ty;
    const maxFriction = CONFIG.FRICTION * normalDelta;
    const tangential = clamp(-vt, -maxFriction, maxFriction);
    body.vx += tx * tangential;
    body.vy += ty * tangential;
  }

  function solveBoundary(body, iteration, frame) {
    const minX = frame ? frame.minX : -body.r;
    const maxX = frame ? frame.maxX : body.r;
    const minY = frame ? frame.minY : -body.r;
    const maxY = frame ? frame.maxY : body.r;

    const left = body.x + minX;
    if (left < WORLD.LEFT) {
      body.x += WORLD.LEFT - left;
      reflectWall(body, 1, 0, CONFIG.WALL_RESTITUTION);
    }
    const right = body.x + maxX;
    if (right > WORLD.RIGHT) {
      body.x -= right - WORLD.RIGHT;
      reflectWall(body, -1, 0, CONFIG.WALL_RESTITUTION);
    }
    const top = body.y + minY;
    if (top < WORLD.TOP_Y) {
      body.y += WORLD.TOP_Y - top;
      reflectWall(body, 0, 1, CONFIG.WALL_RESTITUTION);
    }
    const bottom = body.y + maxY;
    if (bottom > WORLD.FLOOR_Y) {
      body.y -= bottom - WORLD.FLOOR_Y;
      if (body.vy > 0) {
        reflectWall(body, 0, -1, CONFIG.FLOOR_RESTITUTION);
        // Roll toward the floor-contact rolling spin once per step rather than accumulating
        // an unbounded spin kick on every solver iteration. Near-zero slide targets zero spin
        // so settled fruit comes to a full stop instead of creeping.
        if (iteration === 0) {
          const rollingSpin = Math.abs(body.vx) > CONFIG.SPIN_ROLL_DEADZONE ? body.vx / body.r : 0;
          body.spin += (rollingSpin - body.spin) * 0.22;
        }
      }
    }
  }

  function containBody(body, frame) {
    const minX = frame ? frame.minX : -body.r;
    const maxX = frame ? frame.maxX : body.r;
    const minY = frame ? frame.minY : -body.r;
    const maxY = frame ? frame.maxY : body.r;
    const loX = WORLD.LEFT - minX;
    const hiX = WORLD.RIGHT - maxX;
    const loY = WORLD.TOP_Y - minY;
    const hiY = WORLD.FLOOR_Y - maxY;
    if (body.x < loX) body.x = loX;
    else if (body.x > hiX) body.x = hiX;
    if (body.y < loY) body.y = loY;
    else if (body.y > hiY) body.y = hiY;
  }

  function solvePair(a, b, iteration, contactPairs, seenPairs, bounceCandidates, frameA, frameB) {
    const key = a.id < b.id ? a.id + ':' + b.id : b.id + ':' + a.id;
    const merging = !a.boss && !b.boss && a.tier === b.tier && a.tier < tiers.MAX_TIER;
    const invA = 1 / a.mass;
    const invB = 1 / b.mass;
    const invSum = invA + invB;

    if (!frameA && !frameB) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const rSum = a.r + b.r;
      const touchRange = rSum + CONFIG.CONTACT_EPSILON;
      const distSq = dx * dx + dy * dy;
      if (distSq > touchRange * touchRange) return;
      let dist = Math.sqrt(distSq);
      if (iteration === 0) {
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          contactPairs.push([a, b]);
        }
        // Incoming fruit only ends its exemption by touching an already-countable fruit;
        // two freshly thrown fruit bumping each other overhead stay incoming until they drop in.
        if (a.countable) b.touched = true;
        if (b.countable) a.touched = true;
        const tx = dist > 1e-9 ? -dy / dist : 0;
        const ty = dist > 1e-9 ? dx / dist : 1;
        nudgeSpin(a, b, tx, ty);
      }
      if (dist >= rSum) return;
      let nx;
      let ny;
      if (dist > 1e-9) {
        nx = dx / dist;
        ny = dy / dist;
      } else {
        nx = a.id < b.id ? 1 : -1;
        ny = 0;
        dist = 0;
      }
      if (iteration === 0 && !merging) {
        const approach = -((b.vx - a.vx) * nx + (b.vy - a.vy) * ny);
        if (approach > CONFIG.BOUNCE_THRESHOLD) {
          const aOut = -(a.vx * nx + a.vy * ny);
          const bOut = b.vx * nx + b.vy * ny;
          const attackerIsA = aOut <= bOut;
          bounceCandidates.push({
            a,
            b,
            attacker: attackerIsA ? a : b,
            nx: attackerIsA ? -nx : nx,
            ny: attackerIsA ? -ny : ny,
            speed: approach * CONFIG.FRUIT_RESTITUTION
          });
        }
      }
      const penetration = rSum - dist;
      const correction = (Math.max(penetration - CONFIG.SLOP, 0) * CONFIG.POSITION_CORRECTION) / invSum;
      if (correction > 0) {
        a.x -= nx * correction * invA;
        a.y -= ny * correction * invA;
        b.x += nx * correction * invB;
        b.y += ny * correction * invB;
      }
      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn >= 0) return;
      const restitution = -vn > CONFIG.BOUNCE_THRESHOLD ? CONFIG.RESTITUTION : 0;
      const jn = (-(1 + restitution) * vn) / invSum;
      a.vx -= nx * jn * invA;
      a.vy -= ny * jn * invA;
      b.vx += nx * jn * invB;
      b.vy += ny * jn * invB;
      const tx = -ny;
      const ty = nx;
      const vt = rvx * tx + rvy * ty;
      let jt = -vt / invSum;
      const maxFriction = CONFIG.FRICTION * jn;
      jt = clamp(jt, -maxFriction, maxFriction);
      a.vx -= tx * jt * invA;
      a.vy -= ty * jt * invA;
      b.vx += tx * jt * invB;
      b.vy += ty * jt * invB;
      return;
    }

    // Broadphase for compound silhouettes: skip distant pairs before testing sub-circles.
    const bound = (frameA ? frameA.radius : a.r) + (frameB ? frameB.radius : b.r) + CONFIG.CONTACT_EPSILON;
    const bdx = b.x - a.x;
    const bdy = b.y - a.y;
    if (bdx * bdx + bdy * bdy > bound * bound) return;

    let pairRecorded = false;
    let bestBounce = null;
    const circlesA = frameA ? frameA.circles : tiers.SHAPES[a.tier];
    const circlesB = frameB ? frameB.circles : tiers.SHAPES[b.tier];

    for (let ia = 0; ia < circlesA.length; ia++) {
      const ca = circlesA[ia];
      for (let ib = 0; ib < circlesB.length; ib++) {
        const cb = circlesB[ib];
        const dx = b.x + cb.x - (a.x + ca.x);
        const dy = b.y + cb.y - (a.y + ca.y);
        const rSum = ca.r + cb.r;
        const touchRange = rSum + CONFIG.CONTACT_EPSILON;
        const distSq = dx * dx + dy * dy;
        if (distSq > touchRange * touchRange) continue;

        let dist = Math.sqrt(distSq);
        if (iteration === 0 && !pairRecorded) {
          pairRecorded = true;
          if (!seenPairs.has(key)) {
            seenPairs.add(key);
            contactPairs.push([a, b]);
          }
          // Only touching a countable fruit ends the incoming exemption overhead.
          if (a.countable) b.touched = true;
          if (b.countable) a.touched = true;
          // Give spin a gentle nudge toward rolling only on meaningful tangential slip.
          const tx = dist > 1e-9 ? -dy / dist : 0;
          const ty = dist > 1e-9 ? dx / dist : 1;
          nudgeSpin(a, b, tx, ty);
        }

        if (dist >= rSum) continue;

        let nx;
        let ny;
        if (dist > 1e-9) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          // Perfectly concentric fruit: deterministic arbitrary separation axis.
          nx = a.id < b.id ? 1 : -1;
          ny = 0;
          dist = 0;
        }

        if (iteration === 0 && !merging) {
          const approach = -((b.vx - a.vx) * nx + (b.vy - a.vy) * ny);
          if (approach > CONFIG.BOUNCE_THRESHOLD && (!bestBounce || approach > bestBounce.approach)) {
            const aOut = -(a.vx * nx + a.vy * ny);
            const bOut = b.vx * nx + b.vy * ny;
            const attackerIsA = aOut <= bOut;
            bestBounce = {
              attacker: attackerIsA ? a : b,
              nx: attackerIsA ? -nx : nx,
              ny: attackerIsA ? -ny : ny,
              approach
            };
          }
        }

        const penetration = rSum - dist;
        const correction = (Math.max(penetration - CONFIG.SLOP, 0) * CONFIG.POSITION_CORRECTION) / invSum;

        if (correction > 0) {
          a.x -= nx * correction * invA;
          a.y -= ny * correction * invA;
          b.x += nx * correction * invB;
          b.y += ny * correction * invB;
        }

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn >= 0) continue;

        const restitution = -vn > CONFIG.BOUNCE_THRESHOLD ? CONFIG.RESTITUTION : 0;
        const jn = (-(1 + restitution) * vn) / invSum;

        a.vx -= nx * jn * invA;
        a.vy -= ny * jn * invA;
        b.vx += nx * jn * invB;
        b.vy += ny * jn * invB;

        const tx = -ny;
        const ty = nx;
        const vt = rvx * tx + rvy * ty;
        let jt = -vt / invSum;
        const maxFriction = CONFIG.FRICTION * jn;
        jt = clamp(jt, -maxFriction, maxFriction);

        a.vx -= tx * jt * invA;
        a.vy -= ty * jt * invA;
        b.vx += tx * jt * invB;
        b.vy += ty * jt * invB;
      }
    }

    if (bestBounce) {
      bounceCandidates.push({
        a,
        b,
        attacker: bestBounce.attacker,
        nx: bestBounce.nx,
        ny: bestBounce.ny,
        speed: bestBounce.approach * CONFIG.FRUIT_RESTITUTION
      });
    }
  }

  function step(state, dt) {
    const events = [];
    if (state.status !== 'playing') return events;

    state.time += dt;

    // Next batch arrives when the countdown reaches zero; the countdown pauses during a boss wave.
    if (!state.bossActive) {
      state.nextBatchTimer -= dt;
      if (state.nextBatchTimer <= 0) {
        const info = scheduleBatch(state);
        events.push({
          type: 'batch',
          index: info.index,
          count: info.count,
          interval: info.interval,
          boss: info.boss,
          bossRound: info.boss ? info.bossRound : state.bossRound
        });
      }
    }

    // Release queued batch fruit one by one from the top of the crate. Decrement first and
    // carry the remainder so spawns average SPAWN_STAGGER (0.085 s) on the 1/120 s grid.
    if (state.spawnQueue.length > 0) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        const spec = state.spawnQueue.shift();
        const ext = tierExtents(spec.tier, 0);
        const isBoss = !!spec.boss;
        const y = isBoss && Number.isFinite(spec.y) ? spec.y : WORLD.TOP_Y + CONFIG.SPAWN_TOP_PAD - ext.minY;
        const body = makeBody(state, spec.tier, spec.x, y, {
          vx: spec.vx,
          vy: spec.vy,
          angle: 0,
          spin: spec.spin,
          countable: isBoss,
          boss: isBoss
        });
        if (isBoss) clampBodyToWorld(body);
        state.bodies.push(body);
        if (!isBoss && spec.tier > state.maxTier) state.maxTier = spec.tier;
        events.push({ type: 'spawn', bodyId: body.id, tier: spec.tier, x: body.x, y: body.y, r: body.r, batch: state.batches, boss: isBoss });
        state.spawnTimer += CONFIG.SPAWN_STAGGER;
      }
    }

    const bodies = state.bodies;
    const dir = gravityDir(state.tiltX, state.tiltY);
    const gravityX = dir.x * CONFIG.GRAVITY;
    const gravityY = dir.y * CONFIG.GRAVITY;

    // Integrate.
    const frames = new Array(bodies.length);
    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i];
      body.age += dt;
      body.vx += gravityX * dt;
      body.vy += gravityY * dt;
      const drag = Math.max(0, 1 - CONFIG.AIR_DRAG * dt);
      body.vx *= drag;
      body.vy *= drag;
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      body.angle = wrapAngle(body.angle + body.spin * dt);
      body.spin *= Math.max(0, 1 - CONFIG.SPIN_DRAG * dt);
      frames[i] = tierFrame(body.tier, body.angle);
    }

    // Solve contacts. Each fruit's collision silhouette is a union of one or more circles
    // (rotating with the body angle); every cross-circle pair is solved sequentially.
    const contactPairs = [];
    const seenPairs = new Set();
    const bounceCandidates = [];
    for (let iteration = 0; iteration < CONFIG.SOLVER_ITERATIONS; iteration++) {
      for (let i = 0; i < bodies.length; i++) solveBoundary(bodies[i], iteration, frames[i]);
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          solvePair(bodies[i], bodies[j], iteration, contactPairs, seenPairs, bounceCandidates, frames[i], frames[j]);
        }
      }
    }

    // Final containment pass: the last pair correction can never leave fruit in a wall or floor.
    for (let i = 0; i < bodies.length; i++) {
      containBody(bodies[i], frames[i]);
      bodies[i].spin = clampSpin(bodies[i].spin);
    }

    // A newly thrown fruit stops being "incoming" once it is inside the rim, touches
    // another fruit, or has been in play for the fallback window.
    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i];
      const top = frames[i] ? body.y + frames[i].minY : body.y - body.r;
      if (!body.countable && (body.age >= CONFIG.ENTER_FALLBACK || top >= WORLD.RIM_Y || body.touched)) {
        body.countable = true;
      }
    }

    // Merge matching fruit, deterministic by body id order.
    contactPairs.sort((p, q) => p[0].id - q[0].id || p[1].id - q[1].id);
    const dead = new Set();
    const born = [];
    for (let i = 0; i < contactPairs.length; i++) {
      const a = contactPairs[i][0];
      const b = contactPairs[i][1];
      if (dead.has(a.id) || dead.has(b.id)) continue;
      if (a.boss || b.boss) {
        if (!a.boss || !b.boss) continue;
        // Two fuse/boss fruit annihilate instead of merging into a bigger fruit.
        const ax = (a.x + b.x) / 2;
        const ay = (a.y + b.y) / 2;
        dead.add(a.id);
        dead.add(b.id);
        if (state.bossActive) state.bossRemaining = Math.max(0, state.bossRemaining - 2);
        const gained = CONFIG.BOSS_PAIR_POINTS;
        state.score += gained;
        events.push({
          type: 'annihilate',
          x: ax,
          y: ay,
          bodyIds: [a.id, b.id],
          r: a.r,
          gained,
          score: state.score,
          remaining: state.bossActive ? state.bossRemaining : 0,
          round: state.bossRound
        });
        if (state.bossActive && state.bossRemaining === 0) {
          state.bossActive = false;
          state.bossTimer = 0;
          state.nextBatchTimer = state.batchInterval;
          const bonus = CONFIG.BOSS_CLEAR_BONUS;
          state.score += bonus;
          events.push({
            type: 'boss-clear',
            x: ax,
            y: ay,
            r: a.r,
            round: state.bossRound,
            bonus,
            score: state.score
          });
        }
        continue;
      }
      if (a.tier !== b.tier || a.tier >= tiers.MAX_TIER) continue;

      const nextTier = a.tier + 1;
      const radius = tiers.LIST[nextTier].r;
      const totalMass = a.mass + b.mass;
      const mergedAngle = mergeAngles(a.angle, b.angle);
      const simpleMerged = SIMPLE_TIER[nextTier];
      const mergedFrame = simpleMerged ? null : shapeFrame(nextTier, mergedAngle);
      const newReach = simpleMerged ? radius : mergedFrame.radius;
      const ext = simpleMerged ? { minX: -radius, maxX: radius, minY: -radius, maxY: radius } : mergedFrame;
      const x = clamp((a.x + b.x) / 2, WORLD.LEFT - ext.minX, WORLD.RIGHT - ext.maxX);
      const y = clamp((a.y + b.y) / 2, WORLD.TOP_Y - ext.minY, WORLD.FLOOR_Y - ext.maxY);
      // Bigger merges hop a little higher so the pop reads at every tier.
      const pop = CONFIG.MERGE_POP * (0.75 + radius / 180);
      const merged = makeBody(state, nextTier, x, y, {
        vx: (a.vx * a.mass + b.vx * b.mass) / totalMass,
        vy: (a.vy * a.mass + b.vy * b.mass) / totalMass - pop,
        angle: mergedAngle,
        spin: clampSpin((a.spin + b.spin) * 0.4),
        age: Math.max(a.age, b.age),
        // A merge of two already-countable fruit counts immediately (so merging above the
        // rim never pauses the timer). Merging two incoming fruit overhead stays incoming.
        countable: a.countable || b.countable
      });
      dead.add(a.id);
      dead.add(b.id);
      born.push(merged);

      // Merge shockwave: nearby surviving fruit gets shoved outward from the pop center so
      // merges feel disruptive and can loosen/kick a crowded pile. Deterministic body-id order;
      // reach uses each silhouette's real radius so wide/tall shapes are not missed.
      const blastScale = 0.55 + Math.min(nextTier, 10) * 0.065;
      const blastReach = CONFIG.MERGE_BLAST_REACH + newReach * 0.85;
      for (let k = 0; k < bodies.length; k++) {
        const other = bodies[k];
        if (dead.has(other.id)) continue;
        const dx = other.x - x;
        const dy = other.y - y;
        const otherFrame = frames[k];
        const otherReach = otherFrame ? otherFrame.radius : other.r;
        const reach = newReach + otherReach + blastReach;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist >= reach) continue;
        let nx;
        let ny;
        if (dist > 1e-6) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          nx = other.id % 2 ? 0.70710678 : -0.70710678;
          ny = -0.70710678;
        }
        const falloff = 1 - dist / reach;
        const impulse = CONFIG.MERGE_BLAST_IMPULSE * blastScale * falloff;
        other.vx += nx * impulse;
        other.vy += ny * impulse;
      }
      const gained = tiers.pointsFor(nextTier);
      state.score += gained;
      state.merges++;
      if (nextTier > state.maxTier) state.maxTier = nextTier;
      events.push({
        type: 'merge',
        x,
        y,
        tier: nextTier,
        fromTier: a.tier,
        gained,
        score: state.score,
        bodyId: merged.id,
        mergedIds: [a.id, b.id]
      });
    }
    if (dead.size > 0) {
      state.bodies = bodies.filter((body) => !dead.has(body.id)).concat(born);
    }

    // Fruit-vs-fruit bounce: for each fast non-merging contact recorded before the solver,
    // push the body moving into the collision back along its outward normal to at least
    // FRUIT_RESTITUTION * approach speed. Applying it after the solver keeps a light
    // floor-supported target from absorbing the rebound (and same-step consumed fruit is skipped).
    for (let i = 0; i < bounceCandidates.length; i++) {
      const candidate = bounceCandidates[i];
      if (dead.has(candidate.a.id) || dead.has(candidate.b.id)) continue;
      const attacker = candidate.attacker;
      const out = attacker.vx * candidate.nx + attacker.vy * candidate.ny;
      if (out >= candidate.speed) continue;
      const add = candidate.speed - out;
      attacker.vx += candidate.nx * add;
      attacker.vy += candidate.ny * add;
    }

    // Boss wave failure: if any fuse fruit is left when the countdown ends, the run is over.
    if (state.bossActive) {
      state.bossTimer -= dt;
      if (state.bossTimer <= 0) {
        state.bossTimer = 0;
        state.status = 'over';
        state.overReason = 'boss';
        state.overTime = state.time;
        state.accumulator = 0;
        events.push({ type: 'gameover', reason: 'boss', score: state.score, time: state.time });
        return events;
      }
    }

    // "Bin full" rule: countable fruit sticking above the rim starts one shared timer.
    let anyOver = false;
    for (let i = 0; i < state.bodies.length; i++) {
      const body = state.bodies[i];
      if (body.countable && bodyTopY(body) < WORLD.RIM_Y) {
        anyOver = true;
        break;
      }
    }
    if (anyOver) {
      state.overfillTimer += dt;
      if (state.overfillTimer + 1e-9 >= CONFIG.OVERFILL_GRACE) {
        state.overfillTimer = CONFIG.OVERFILL_GRACE;
        state.status = 'over';
        state.overReason = 'overfill';
        state.overTime = state.time;
        state.accumulator = 0;
        events.push({ type: 'gameover', reason: 'overfill', score: state.score, time: state.time });
      }
    } else {
      state.overfillTimer = 0;
    }

    return events;
  }

  /** Realtime frame advance: capped delta + accumulator, for requestAnimationFrame. */
  function advance(state, deltaSeconds) {
    const events = [];
    if (state.status !== 'playing') return events;
    const delta = clamp(Number(deltaSeconds) || 0, 0, CONFIG.MAX_FRAME_DT);
    state.accumulator += delta;
    let steps = 0;
    while (state.accumulator + 1e-12 >= FIXED_DT && steps < CONFIG.MAX_FRAME_STEPS && state.status === 'playing') {
      state.accumulator -= FIXED_DT;
      if (state.accumulator < 0) state.accumulator = 0;
      const stepEvents = step(state, FIXED_DT);
      for (let i = 0; i < stepEvents.length; i++) events.push(stepEvents[i]);
      steps++;
    }
    if (steps >= CONFIG.MAX_FRAME_STEPS || state.status !== 'playing') state.accumulator = 0;
    return events;
  }

  /** Exact fixed-step advance for tools, replay and debug stepping. */
  function run(state, seconds) {
    const events = [];
    const count = Math.floor((Math.max(Number(seconds) || 0, 0) + 1e-9) / FIXED_DT);
    for (let i = 0; i < count && state.status === 'playing'; i++) {
      const stepEvents = step(state, FIXED_DT);
      for (let j = 0; j < stepEvents.length; j++) events.push(stepEvents[j]);
    }
    if (state.status === 'playing') state.accumulator = 0;
    return events;
  }

  function countOverfull(state) {
    let n = 0;
    for (let i = 0; i < state.bodies.length; i++) {
      const body = state.bodies[i];
      if (body.countable && bodyTopY(body) < WORLD.RIM_Y) n++;
    }
    return n;
  }

  FJ.engine = Object.freeze({
    ENGINE_VERSION,
    CONFIG,
    WORLD,
    createGame,
    start,
    pause,
    resume,
    togglePause,
    setTilt,
    gravityDir,
    batchIntervalFor,
    batchSizeFor,
    bossCountFor,
    bossTimeForCount,
    forceNextBatch,
    requestEarlyDump,
    addFruit,
    addBossFruit,
    step,
    advance,
    run,
    countOverfull,
    shapeFrame,
    tierExtents,
    bodyExtents,
    bodyCircles
  });
})(globalThis);
