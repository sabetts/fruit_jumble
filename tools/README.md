# Fruit Jumble tools

Developer and debugging CLI tools. All of them import the browser-safe engine sources through
`lib/load-engine.mjs`, so they exercise the exact rules the shipped `index.html` runs. None of them
are part of the runtime game. See [`../docs/TESTING.md`](../docs/TESTING.md) for the full handbook.

| Tool | What it does |
|---|---|
| `build.mjs` | Compile `src/` into the single self-contained `index.html` (`--check` verifies freshness). |
| `serve.mjs` | Dependency-free static server for the built game (`/`, `/index.html`, `/health`). |
| `simulate.mjs` | Run batches of seeded games with the deterministic tilt bot (`tumble-v3`); prints length/score/batches/boss-waves/merges/endings/top tiers and fails on non-termination or physics sanity problems. `--json` is deterministic. |
| `replay.mjs` | Verify or record a golden replay fixture (`{step, tiltX, tiltY}` actions + state hash), or run one seed and print its summary. `--write-fixture` requires `--seed`. |
| `probe.mjs` | Diagnose one seeded game with a narrative timeline of batches, boss waves, fuse-fruit pops, annihilations, clears and game over; lists surviving fuse fruit when a boss wave times out. Supports `--verbose` and `--json`. |
| `lib/load-engine.mjs` | Load the engine/tiers/RNG IIFEs into Node and export `engine`, `tiers`, `rng`, `CONFIG`, `WORLD`. |
| `lib/bot.mjs` | Deterministic tilt bot (`BOT_VERSION` lives here): pair-aligning tilt for normal play, pair alignment + periodic kick for boss waves (overfill-only danger override during a boss), danger override. Bump the version if the heuristic changes and regenerate fixtures. |
| `lib/replay-runner.mjs` | Bot recording, action replay, state hash (`cyrb53`), strict fixture schema validation and per-step physics/boss sanity checks. |

Quick diagnostics:

```bash
node tools/probe.mjs --seed review-3 --verbose   # timeline + surviving fuse fruit if boss timeout
node tools/simulate.mjs --games 25 --seed review # aggregate stats + endings histogram
node tools/replay.mjs --fixture tests/fixtures/smoke-replay.json
node tools/build.mjs --check
```
