/**
 * Single-game diagnostic probe for Fruit Jumble.
 *
 * Plays one seeded game with the deterministic tilt bot and prints a timeline of
 * batches, boss waves, annihilations, fusion timers and the final ending, plus the
 * positions of any fuse fruit left when a boss wave times out. Useful when tuning
 * the bot or boss rules without reading through the full simulator output.
 *
 *   node tools/probe.mjs --seed review-6 --verbose
 *   node tools/probe.mjs --seed review-0 --max-time 600 --json
 */
import { engine, tiers, CONFIG } from './lib/load-engine.mjs';
import { createBot, BOT_VERSION, BOT_DECISION_STEPS } from './lib/bot.mjs';
import { summarize, checkStateSanity, hashState, round3 } from './lib/replay-runner.mjs';

function readValue(argv, index, flag) {
  if (index + 1 >= argv.length || argv[index + 1].startsWith('--')) {
    throw new Error(`probe: ${flag} needs a value`);
  }
  return argv[index + 1];
}

function parseArgs(argv) {
  const args = { seed: 'probe-0', maxTime: 600, verbose: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seed') args.seed = readValue(argv, i++, a);
    else if (a === '--max-time') args.maxTime = Number(readValue(argv, i++, a));
    else if (a === '--verbose' || a === '-v') args.verbose = true;
    else if (a === '--json') args.json = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error('probe: unknown argument ' + a);
  }
  if (!args.seed) throw new Error('probe: --seed must not be empty');
  if (!(args.maxTime > 0) || !Number.isFinite(args.maxTime)) {
    throw new Error('probe: --max-time must be a positive number');
  }
  return args;
}

function help() {
  console.log(`Fruit Jumble diagnostic probe (bot ${BOT_VERSION})

Usage: node tools/probe.mjs [options]
  --seed TEXT      game seed (default "probe-0")
  --max-time SEC   stop after this many simulated seconds (default 600)
  --verbose, -v    print a narrative timeline (batches, boss waves, clears, annihilations)
  --json           print machine-readable JSON
  --help, -h       this help

Prints the final outcome (overfill vs boss-wave timeout), boss timing, fuse fruit
positions if a wave times out, and any runtime sanity problems.`);
}

export function probeRun(seed, options = {}) {
  const maxSteps = Math.floor((options.maxTime || 600) / CONFIG.FIXED_DT);
  const state = engine.createGame({ seed });
  engine.start(state);
  const bot = createBot();
  const events = [];
  const problems = [];
  let step = 0;
  while (state.status === 'playing' && step < maxSteps) {
    if (step % BOT_DECISION_STEPS === 0) {
      const tilt = bot.chooseTilt(state);
      engine.setTilt(state, round3(tilt.x), round3(tilt.y));
    }
    const stepEvents = engine.step(state, CONFIG.FIXED_DT);
    step++;
    for (const ev of stepEvents) {
      if (ev.type === 'spawn' && !ev.boss) continue;
      events.push({ step, time: Number(state.time.toFixed(3)), ...ev });
    }
    const sanity = checkStateSanity(state);
    if (sanity.length > 0 && problems.length < 24) {
      for (const problem of sanity) {
        const message = `step ${step}: ${problem}`;
        if (!problems.includes(message) && problems.length < 24) problems.push(message);
      }
    }
  }
  if (state.status !== 'over') problems.push(`did not finish within ${options.maxTime || 600}s (status ${state.status})`);
  const summary = summarize(state);
  const survivingBosses = state.bodies
    .filter((b) => b.boss)
    .map((b) => ({ id: b.id, x: round3(b.x), y: round3(b.y), vx: round3(b.vx), vy: round3(b.vy) }));
  return {
    seed,
    bot: BOT_VERSION,
    steps: step,
    summary,
    survivingBosses,
    stateHash: hashState(state),
    problems,
    events: options.verbose ? events : undefined
  };
}

function fmtEvent(ev) {
  if (ev.type === 'batch') {
    return ev.boss
      ? `t=${ev.time.toFixed(2)}s  BOSS WAVE ${ev.bossRound} starts (${ev.count} fuse fruit)`
      : `t=${ev.time.toFixed(2)}s  batch ${ev.index} (${ev.count} fruit)`;
  }
  if (ev.type === 'spawn' && ev.boss) return `t=${ev.time.toFixed(2)}s  fuse fruit #${ev.bodyId} pops in at (${ev.x.toFixed(0)}, ${ev.y.toFixed(0)})`;
  if (ev.type === 'annihilate') return `t=${ev.time.toFixed(2)}s  annihilate pair (${ev.remaining} left) +${ev.gained}`;
  if (ev.type === 'boss-clear') return `t=${ev.time.toFixed(2)}s  boss wave ${ev.round} cleared +${ev.bonus}`;
  if (ev.type === 'gameover') return `t=${ev.time.toFixed(2)}s  game over: ${ev.reason} (score ${ev.score})`;
  return JSON.stringify(ev);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    help();
    return;
  }
  const result = probeRun(args.seed, { maxTime: args.maxTime, verbose: args.verbose });
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (args.verbose && result.events) {
      for (const ev of result.events) console.log(fmtEvent(ev));
    }
    const s = result.summary;
    console.log(
      `probe ${args.seed}: ${s.status}  end=${s.overReason}  time=${s.time}s  batches=${s.batches}  bossWaves=${s.bossRound}  bossRemaining=${s.bossRemaining}  merges=${s.merges}  score=${s.score}  top=${s.maxTierName}`
    );
    if (result.survivingBosses.length > 0) {
      console.log(
        'surviving fuse fruit: ' +
          result.survivingBosses.map((b) => `#${b.id}(${b.x.toFixed(0)},${b.y.toFixed(0)})`).join(' ')
      );
    }
    console.log(`stateHash=${result.stateHash}`);
    if (result.problems.length > 0) {
      console.log('problems:\n  ' + result.problems.join('\n  '));
    }
  }
  if (result.problems.length > 0) process.exitCode = 1;
}

import path from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}
