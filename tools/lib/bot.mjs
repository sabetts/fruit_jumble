import { engine, tiers } from './load-engine.mjs';

const { WORLD, CONFIG } = engine;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export const BOT_VERSION = 'tumble-v3';
export const BOT_DECISION_INTERVAL = 0.25; // seconds between tilt decisions
export const BOT_DECISION_STEPS = Math.round(BOT_DECISION_INTERVAL / CONFIG.FIXED_DT);

/**
 * Deterministic tilt bot used by the simulator and replay fixtures.
 * It reads only the public game state: it looks for the closest same-tier pairs,
 * picks a tilt whose gravity direction lines them up (preferring directions that pin
 * the leading fruit against a wall/floor), and falls back to straight down near danger.
 * During a boss wave it focuses on pairing the fuse fruit together.
 * Version the strategy name in fixtures if this heuristic changes.
 */
export function createBot() {
  // Candidate tilt inputs in [-1, 1]^2; gravityDir maps each to a direction on the circle.
  const candidates = [{ x: 0, y: 0, g: engine.gravityDir(0, 0) }];
  const ring = 24;
  for (let i = 0; i < ring; i++) {
    const angle = (i / ring) * Math.PI * 2;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    candidates.push({ x, y, g: engine.gravityDir(x, y) });
  }

  function extentHalf(body) {
    const ext = engine.bodyExtents(body);
    return { minX: ext.minX, maxX: ext.maxX, minY: ext.minY, maxY: ext.maxY };
  }

  /** Distance from a body's center to the nearest wall in gravity direction (gx, gy). */
  function travelToWall(body, gx, gy) {
    const ext = extentHalf(body);
    const loX = WORLD.LEFT - ext.minX;
    const hiX = WORLD.RIGHT - ext.maxX;
    const loY = WORLD.TOP_Y - ext.minY;
    const hiY = WORLD.FLOOR_Y - ext.maxY;
    let best = Infinity;
    if (gx > 1e-6) best = Math.min(best, (hiX - body.x) / gx);
    else if (gx < -1e-6) best = Math.min(best, (loX - body.x) / gx);
    if (gy > 1e-6) best = Math.min(best, (hiY - body.y) / gy);
    else if (gy < -1e-6) best = Math.min(best, (loY - body.y) / gy);
    return Math.max(0, best);
  }

  function dangerBodies(state) {
    const list = [];
    for (const body of state.bodies) {
      if (!body.countable) continue;
      const ext = engine.bodyExtents(body);
      if (body.y + ext.minY < WORLD.RIM_Y + 36) list.push(body);
    }
    return list;
  }

  function chooseTilt(state) {
    const bossMode = state.bossActive && state.bossRemaining > 0;
    const bodies = bossMode
      ? state.bodies.filter((b) => b.boss)
      : state.bodies.filter((b) => !b.boss && b.tier < tiers.MAX_TIER);
    // During a boss wave only real overfill danger overrides pairing; fuse fruit themselves sit
    // inside the safe ring and should not trigger the proactive near-rim bias.
    const danger = bossMode ? state.overfillTimer > 0 : state.overfillTimer > 0 || dangerBodies(state).length > 0;

    // Danger: push straight down and slightly toward the middle of the bin.
    if (danger) {
      let sx = 0;
      let sy = 0;
      for (const body of dangerBodies(state)) {
        sx += body.x - WORLD.W / 2;
        sy += 1;
      }
      const len = Math.hypot(sx, sy) || 1;
      const wx = -sx / len;
      const wy = 1.0;
      const wl = Math.hypot(wx, wy) || 1;
      const dx = wx / wl;
      const dy = wy / wl;
      let best = candidates[0];
      let bestScore = -Infinity;
      for (const cand of candidates) {
        const s = cand.g.x * dx + cand.g.y * dy;
        if (s > bestScore) {
          bestScore = s;
          best = cand;
        }
      }
      return { x: best.x, y: best.y };
    }

    // Collect same-tier pairs.
    const pairs = [];
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        if (bodies[i].tier !== bodies[j].tier) continue;
        const dx = bodies[j].x - bodies[i].x;
        const dy = bodies[j].y - bodies[i].y;
        const dist = Math.hypot(dx, dy) || 1;
        pairs.push({
          a: bodies[i],
          b: bodies[j],
          dx: dx / dist,
          dy: dy / dist,
          dist,
          tier: bodies[i].tier
        });
      }
    }

    if (pairs.length === 0) return { x: 0, y: 0 };

    let best = candidates[0];
    let bestScore = -Infinity;
    const bossElapsed = bossMode ? Math.max(0, state.bossTimeLimit - state.bossTimer) : 0;
    const kickPhase = bossMode ? Math.floor(bossElapsed / 1.2) % 3 : 0;
    for (const cand of candidates) {
      const gx = cand.g.x;
      const gy = cand.g.y;
      let score = 0;
      for (const pair of pairs) {
        // Alignment with the pair axis (either sign rolls them together once one pins).
        const align = Math.abs(gx * pair.dx + gy * pair.dy);
        if (align < 0.2) continue;
        // Leading fruit along gravity: the one further along (gx, gy).
        const aLead = pair.a.x * gx + pair.a.y * gy >= pair.b.x * gx + pair.b.y * gy;
        const lead = aLead ? pair.a : pair.b;
        const rem = travelToWall(lead, gx, gy);
        const pinBonus = 1 + 0.9 * (1 - Math.min(rem, 260) / 260);
        const closeness = 1 / (pair.dist + 30);
        const tierWeight = 1 + pair.tier * 0.2;
        score += align * align * closeness * pinBonus * tierWeight * 100;
      }
      // Boss waves: periodically add a horizontal jostle bias so jammed pairs roll free.
      if (bossMode && kickPhase === 2) {
        score += 6 * gx * (Math.floor(bossElapsed / 0.4) % 2 === 0 ? 1 : -1);
      }
      // Avoid pushing fruit up into the danger headroom unless nothing else scores.
      if (gy < -0.15) score *= 0.35;
      // Mild preference for staying near neutral so fruit settles between decisions.
      score -= Math.hypot(cand.x, cand.y) * 0.01;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    return { x: best.x, y: best.y };
  }

  return { chooseTilt, version: BOT_VERSION };
}
