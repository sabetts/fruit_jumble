/**
 * Headless balance + stability simulator for Fruit Jumble.
 *
 * Runs a deterministic tilt bot through full seeded games using the real engine.
 * Use it after changing physics constants, batch sizes/timings, fruit weights or the overfill rule.
 *
 *   node tools/simulate.mjs
 *   node tools/simulate.mjs --games 100 --seed balance-1
 *   node tools/simulate.mjs --games 10 --json
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from './lib/load-engine.mjs';
import { recordBotRun, summarize, checkStateSanity, hashState } from './lib/replay-runner.mjs';
import { BOT_VERSION } from './lib/bot.mjs';

function readValue(argv, index, flag) {
  if (index + 1 >= argv.length || argv[index + 1].startsWith('--')) {
    throw new Error(`simulate: ${flag} needs a value`);
  }
  return argv[index + 1];
}

function parseArgs(argv) {
  const args = { games: 25, seed: 'sim', maxTime: 600, json: false, verbose: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--games') args.games = Number(readValue(argv, i++, a));
    else if (a === '--seed') args.seed = readValue(argv, i++, a);
    else if (a === '--max-time') args.maxTime = Number(readValue(argv, i++, a));
    else if (a === '--json') args.json = true;
    else if (a === '--verbose' || a === '-v') args.verbose = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error('simulate: unknown argument ' + a);
  }
  if (!Number.isInteger(args.games) || args.games < 1) throw new Error('simulate: --games must be a positive integer');
  if (!(args.maxTime > 0) || !Number.isFinite(args.maxTime)) throw new Error('simulate: --max-time must be a positive number');
  if (!args.seed) throw new Error('simulate: --seed must not be empty');
  return args;
}

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    min: sorted[0] || 0,
    median: quantile(sorted, 0.5),
    mean: sum / (sorted.length || 1),
    max: sorted[sorted.length - 1] || 0
  };
}

function fmt(n, digits = 1) {
  return Number(n).toFixed(digits).replace(/\.0+$/, '');
}

function help() {
  console.log(`Fruit Jumble simulator (bot ${BOT_VERSION})

Usage: node tools/simulate.mjs [options]
  --games N        number of seeded games (default 25)
  --seed TEXT      base seed; game i uses "<seed>-<i>" (default "sim")
  --max-time SEC   stop counting a game as stuck after this many simulated seconds (default 600)
  --json           print machine-readable JSON
  --verbose, -v    print one line per game
  --help, -h       this help

Exit code is non-zero if any game does not end or fails physics sanity checks.`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    help();
    return;
  }
  const maxSteps = Math.floor(args.maxTime / CONFIG.FIXED_DT);
  const started = Date.now();
  const games = [];
  let failures = 0;

  for (let i = 0; i < args.games; i++) {
    const seed = `${args.seed}-${i}`;
    const run = recordBotRun({ seed, maxSteps });
    const summary = summarize(run.state);
    const problems = [...new Set([...run.problems, ...checkStateSanity(run.state)])];
    if (run.state.status !== 'over') problems.push(`did not finish (status ${run.state.status} after ${args.maxTime}s)`);
    if (problems.length) failures++;
    const game = {
      seed,
      status: run.state.status,
      steps: run.steps,
      score: summary.score,
      batches: summary.batches,
      bossRound: summary.bossRound,
      merges: summary.merges,
      maxTier: summary.maxTier,
      maxTierName: summary.maxTierName,
      overReason: summary.overReason,
      time: summary.time,
      bodies: summary.bodies,
      stateHash: hashState(run.state),
      problems
    };
    games.push(game);
    if (args.verbose && !args.json) {
      console.log(
        `${seed.padEnd(18)} ${game.status.padEnd(7)} t=${fmt(game.time)}s batches=${game.batches} boss=${game.bossRound} merges=${game.merges} score=${game.score} top=${game.maxTierName} end=${game.overReason}` +
          (problems.length ? '  !! ' + problems.join('; ') : '')
      );
    }
  }

  const tierHistogram = {};
  for (const g of games) tierHistogram[g.maxTierName] = (tierHistogram[g.maxTierName] || 0) + 1;
  const endingHistogram = {};
  for (const g of games) endingHistogram[g.overReason] = (endingHistogram[g.overReason] || 0) + 1;
  const aggregate = {
    bot: BOT_VERSION,
    games: args.games,
    seedBase: args.seed,
    finished: games.filter((g) => g.status === 'over').length,
    failures,
    time: stats(games.map((g) => g.time)),
    score: stats(games.map((g) => g.score)),
    batches: stats(games.map((g) => g.batches)),
    bossWaves: stats(games.map((g) => g.bossRound)),
    merges: stats(games.map((g) => g.merges)),
    maxTierHistogram: tierHistogram,
    endingHistogram,
    maxTierOverall: Math.max(...games.map((g) => g.maxTier)),
    maxTierNames: games.map((g) => g.maxTierName)
  };

  if (args.json) {
    console.log(JSON.stringify({ aggregate, games }, null, 2));
  } else {
    const elapsedMs = Date.now() - started;
    console.log(`Fruit Jumble simulator — bot ${BOT_VERSION}`);
    console.log(`games ${aggregate.games}  seed base "${args.seed}"  finished ${aggregate.finished}/${aggregate.games}  failures ${failures}  (${elapsedMs} ms)`);
    console.log(`time s   min ${fmt(aggregate.time.min)}  median ${fmt(aggregate.time.median)}  mean ${fmt(aggregate.time.mean)}  max ${fmt(aggregate.time.max)}`);
    console.log(`score    min ${fmt(aggregate.score.min)}  median ${fmt(aggregate.score.median)}  mean ${fmt(aggregate.score.mean)}  max ${fmt(aggregate.score.max)}`);
    console.log(`batches  min ${fmt(aggregate.batches.min, 0)}  median ${fmt(aggregate.batches.median, 0)}  mean ${fmt(aggregate.batches.mean)}  max ${fmt(aggregate.batches.max, 0)}`);
    console.log(`boss     min ${fmt(aggregate.bossWaves.min, 0)}  median ${fmt(aggregate.bossWaves.median, 0)}  mean ${fmt(aggregate.bossWaves.mean)}  max ${fmt(aggregate.bossWaves.max, 0)}`);
    console.log(`merges   min ${fmt(aggregate.merges.min, 0)}  median ${fmt(aggregate.merges.median, 0)}  mean ${fmt(aggregate.merges.mean)}  max ${fmt(aggregate.merges.max, 0)}`);
    console.log(`top tier histogram: ${Object.entries(tierHistogram).map(([k, v]) => `${k}:${v}`).join('  ')}`);
    console.log(`endings  ${Object.entries(endingHistogram).map(([k, v]) => `${k}:${v}`).join('  ')}`);
    if (failures > 0) {
      console.log('\nFailures:');
      for (const g of games) if (g.problems.length) console.log(`  ${g.seed}: ${g.problems.join('; ')}`);
    }
  }

  if (failures > 0) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}
