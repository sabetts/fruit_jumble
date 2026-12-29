/**
 * Replay and fixture tool for Shake It.
 *
 * Verify the committed smoke fixture:
 *   node tools/replay.mjs --fixture tests/fixtures/smoke-replay.json
 * (or simply `npm run fixture`, or run with no arguments)
 *
 * Record a new fixture from the deterministic greedy bot:
 *   node tools/replay.mjs --write-fixture tests/fixtures/my-replay.json --seed my-seed
 *
 * Run a seed without writing anything:
 *   node tools/replay.mjs --seed my-seed --max-time 300
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from './lib/load-engine.mjs';
import {
  makeFixture,
  verifyFixture,
  recordBotRun,
  summarize,
  hashState,
  checkStateSanity
} from './lib/replay-runner.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_FIXTURE = path.join(ROOT, 'tests/fixtures/smoke-replay.json');

function readValue(argv, index, flag) {
  if (index + 1 >= argv.length || argv[index + 1].startsWith('--')) {
    throw new Error(`replay: ${flag} needs a value`);
  }
  return argv[index + 1];
}

function parseArgs(argv) {
  const args = { fixture: null, writeFixture: null, seed: null, botSeed: null, maxTime: 600, quiet: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--fixture') args.fixture = readValue(argv, i++, a);
    else if (a === '--write-fixture') args.writeFixture = readValue(argv, i++, a);
    else if (a === '--seed') args.seed = readValue(argv, i++, a);
    else if (a === '--bot-seed') args.botSeed = readValue(argv, i++, a);
    else if (a === '--max-time') args.maxTime = Number(readValue(argv, i++, a));
    else if (a === '--quiet' || a === '-q') args.quiet = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error('replay: unknown argument ' + a);
  }
  if (!Number.isFinite(args.maxTime) || args.maxTime <= 0) {
    throw new Error('replay: --max-time must be a finite number greater than 0');
  }
  if (args.fixture !== null && !args.fixture) throw new Error('replay: --fixture needs a path');
  if (args.writeFixture !== null && !args.writeFixture) throw new Error('replay: --write-fixture needs a path');
  if (args.seed !== null && !args.seed) throw new Error('replay: --seed must not be empty');
  return args;
}

function help() {
  console.log(`Shake It replay tool

Usage:
  node tools/replay.mjs [--fixture PATH]        verify a fixture (default: tests/fixtures/smoke-replay.json)
  node tools/replay.mjs --write-fixture PATH --seed SEED [--bot-seed SEED] [--max-time SEC]
  node tools/replay.mjs --seed SEED [--max-time SEC]
  node tools/replay.mjs --help

A fixture stores the initial seed, every tilt change {step, tiltX, tiltY}, and the expected final
state fingerprint. Any engine/RNG change that alters outcomes will fail the check.`);
}

function printSummary(label, summary, run, hash) {
  console.log(
    `${label}: ${summary.status}  time=${summary.time}s  batches=${summary.batches}  merges=${summary.merges}  score=${summary.score}  top=${summary.maxTierName}  bodies=${summary.bodies}`
  );
  console.log(
    `  steps=${run.steps}  actions=${run.actionsRun === undefined ? run.actions.length : run.actionsRun}  stateHash=${hash}`
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    help();
    return;
  }

  if (args.writeFixture) {
    const outPath = path.resolve(process.cwd(), args.writeFixture);
    const seed = args.seed || 'fixture-' + Date.now().toString(36);
    const fixture = makeFixture(seed, {
      botSeed: args.botSeed === null ? undefined : args.botSeed,
      maxTime: args.maxTime
    });
    const selfCheck = verifyFixture(fixture);
    if (!selfCheck.ok) {
      console.error('replay: generated fixture failed its own verification');
      console.error(JSON.stringify({ schemaErrors: selfCheck.schemaErrors, mismatches: selfCheck.mismatches }, null, 2));
      process.exitCode = 1;
      return;
    }
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(fixture, null, 2) + '\n');
    if (!args.quiet) {
      console.log(`replay: wrote ${path.relative(process.cwd(), outPath)} (${fixture.actions.length} actions, seed "${seed}")`);
      printSummary('  result', selfCheck.summary, selfCheck.run, fixture.expected.stateHash);
    }
    return;
  }

  if (args.fixture || !args.seed) {
    const file = path.resolve(process.cwd(), args.fixture || DEFAULT_FIXTURE);
    const fixture = JSON.parse(await readFile(file, 'utf8'));
    const check = verifyFixture(fixture);
    if (!check.ok) {
      console.error(`replay: FAIL ${path.relative(process.cwd(), file)}`);
      for (const message of check.schemaErrors || []) console.error(`  schema: ${message}`);
      for (const m of check.mismatches) {
        console.error(`  ${m.key}: expected ${JSON.stringify(m.expected)}, got ${JSON.stringify(m.actual)}`);
      }
      process.exitCode = 1;
      return;
    }
    if (!args.quiet) {
      console.log(`replay: PASS ${path.relative(process.cwd(), file)}`);
      printSummary('  result', check.summary, check.run, check.actual.stateHash);
    }
    return;
  }

  // --seed without a fixture: just run the bot and print a summary.
  const run = recordBotRun({
    seed: args.seed,
    botSeed: args.botSeed === null ? undefined : args.botSeed,
    maxSteps: Math.floor(args.maxTime / CONFIG.FIXED_DT)
  });
  const summary = summarize(run.state);
  const problems = checkStateSanity(run.state);
  if (run.state.status !== 'over') problems.push(`did not finish within ${args.maxTime}s (status ${run.state.status})`);
  run.actionsRun = run.actions.length;
  if (!args.quiet) printSummary(`replay seed "${args.seed}"`, summary, run, hashState(run.state));
  if (problems.length > 0) {
    console.error('replay: FAIL ' + problems.join('; '));
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
