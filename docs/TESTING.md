# Testing and debugging Fruit Jumble

This handbook is for future agents and contributors. Everything needed to build, simulate, replay, debug and browser-test the game lives in this repository.

## Prerequisites

- Node.js 22 or newer (developed on Node 26).
- `npm install` once, for `@playwright/test` (the only dev dependency).
- A Chromium build for Playwright. If none is installed: `npx playwright install chromium`. On machines with a pre-seeded browser cache, set `PLAYWRIGHT_BROWSERS_PATH` to that cache before running E2E tests.

The game has no runtime dependencies and no build tools beyond `tools/build.mjs` and Node's standard library.

## Command map

| Command | What it does |
|---|---|
| `npm run build` | Compile `src/` into the single self-contained `index.html` |
| `npm run check:build` | Fail if committed `index.html` differs from a fresh build |
| `npm run test:unit` | `node --test tests/unit/*.test.js` |
| `npm run test:e2e` | Playwright tests + screenshots |
| `npm test` | `check:build` + unit + E2E; does **not** rewrite `index.html` |
| `npm run test:all` | `build` first, then the full `npm test` chain |
| `npm start` | `prestart` builds, then serves `index.html` on `:8080` |
| `npm run serve` | Same without the `start` alias (`preserve` still builds) |
| `npm run simulate -- --games 25 --seed sim` | Headless seeded balance/stability simulator |
| `npm run replay -- --fixture <file>` | Verify a replay fixture against its state hash |
| `npm run fixture` | Verify `tests/fixtures/smoke-replay.json` |
| `node tools/replay.mjs --write-fixture <file> --seed <seed>` | Record a new bot fixture |
| `node tools/replay.mjs --seed <seed>` | Run the bot once and print a summary |
| `node tools/serve.mjs --debug` | Serve locally and print the `?debug=1` URL |

`npm test` deliberately does not rebuild. If you edited source and the artifact is stale, the first test fails with “index.html is stale”; run `npm run build` and include the regenerated artifact in the same commit.

## Unit tests (`tests/unit/`, 84 tests)

- **`tiers-rng.test.js`** (5) — 13-tier ladder ordering/radii/palette/weights/points, collision `SHAPES` structure (circle counts and centered single-circle fast-path radius), pinned mulberry32 output for `fruit-jumble`, seed hashing, weighted pick distributions, range/determinism checks.
- **`engine.test.js`** (55) — ready/playing/paused/over lifecycle including paused `run()` leaving the accumulator and state byte-identical; early-dump gating/rejection and batch scheduling; boss-wave scheduling every 5th batch with far-apart fuse fruit inside the safe area, scaling 2/4/6… to the 12 cap, paused normal-batch countdown, boss+fuse annihilate (never ladder-merge, one pair per fruit per step, pair points + clear bonus, countdown restart), and boss timeout `overReason='boss'` game over; deterministic first batch scheduling, batch spec bounds, spawn cadence alternating 10/11 fixed steps (average `SPAWN_STAGGER` 0.085 s), spawn `maxTier` update, incoming merge age preservation and countable+incoming merge, batch spawn order and timer-driven next batch with `batch`/`spawn` events; `forceNextBatch`; tilt clamping/non-finite handling and continuous `gravityDir` mapping (right/left/up/steep/diagonal unit vectors, no up-flip discontinuity); gravity push right/left/up to ceiling and back down; settling on floor with spin/angle rest; floor bounce with shrinking second bounce; fruit-vs-fruit bounce off a different tier, matching fruit merging instead of bouncing, top-tier Dragon bounce, `BOUNCE_THRESHOLD` boundary; side wall/ceiling containment under full tilt; Pear/Lemon/Strawberry/Banana silhouette collision edges, compound extents and floor settling; wrapped circular merge angle; rotated extents/containment/overfill top/angle wrap; merge scoring/events for every tier; no top-tier merge; different/far fruit; cascades; three/four-of-a-kind; edge merge clamp; overfill timer/grace exact 2.5 s; incoming exemption (spawned fruit stays exempt above rim, touching a countable fruit ends it, two incoming fruit bumping/merging overhead stay exempt, countable merges stay countable, 1 s fallback); tilted-up gravity pinning fruit at the ceiling until fallback; timer reset/save/reset-on-merge cases; pause freezing timer; `addFruit` validation and crate clamping; `advance` 60/120 Hz vs `run` and frame caps; spawn onto packed crate; dense settled-pile overlap (<2 units) plus spin/angle rest regression; long deterministic batch sessions ending in `over`; deterministic tilt scripts.
- **`fx.test.js`** (4) — merge scale pop envelope/expiry, large-tier amplitude taper, reduced-motion suppression and dynamic toggle clearing in-flight pops, boss spawn/annihilate/clear effects under normal and reduced motion.
- **`build.test.js`** (7) — committed `index.html` exactly matches `buildHtml()`; deterministic output; explicit module order and manifest exactness; one inline script, no external subresources/network APIs, payload under 200 KB; negative validator tests for relative/external URL variants including quoted `>` attributes, CSS `@import`/`url()`/`image-set()`, forbidden JS APIs, stray modules, duplicate manifest entries, `validateOutputHtml` unresolved markers/external URLs; debug hook (`window.__fruitJumble`) gated behind `?debug=1`.
- **`replay.test.js`** (7) — committed smoke fixture (`tumble-v2`, expected `bossRound`) replays to the exact state hash; re-recording the same seed reproduces identical tilt actions/hash; tampering with expected score or one tilt action is detected; fixture builder is deterministic and refuses invalid/non-terminating runs; strict schema tests reject `{}`, missing/extra expected keys, non-over status, wrong metadata (`bot` must be `tumble-v2`), unsorted/negative/beyond-max steps, non-finite/out-of-range tilt actions; trailing unreachable actions fail verification; runtime sanity catches transient corruption (non-finite body, ceiling escape, out-of-range tilt, spin cap, exceeding `maxTier`, duplicate body ids, invalid `overTime`, out-of-bounds spawn specs, invalid boss flags/tiers/spawn bounds, invalid boss counters/`overReason`).
- **`tools.test.js`** (6) — static server serves only `/`, `/index.html`, `/health` (404 for source/traversal, 405 for POST, HEAD headers/no body, generic 500 without path leak when `index.html` is unavailable); server CLI validation; simulator CLI `--help`, runs a real game, rejects bad/missing options and produces byte-identical `--json` output; replay CLI `--help` (no `--bot-seed`), verifies the committed fixture, rejects hollow/malformed fixtures, refuses to write non-terminating/invalid-time fixtures.

Unit tests import the browser-safe source files directly (`tiers.js`, `rng.js`, `engine.js`, `fx.js`) as side-effect ESM imports; Node tools load the engine through `tools/lib/load-engine.mjs`. The engine sources are IIFEs attached to `globalThis.FruitJumble`, so there is no duplicate logic between Node and browser.

## Engine invariants worth remembering

Read `AGENTS.md` for the full list; the tests enforce these in particular:

- No wall-clock, DOM, canvas, `Math.random` or hidden RNG in `src/js/engine.js`.
- `FIXED_DT` only changes if fixtures, timings and docs are regenerated deliberately.
- `tiltX`/`tiltY` are clamped to `[-1, 1]`, hashed gameplay state; `gravityDir(0, 0)` is straight down and the mapping is continuous.
- Batch spawning updates `maxTier` for normal fruit only; spawn cadence carries timer remainder (avg 0.085 s); merge newborns keep `age = max(parent ages)`; `run()` only resets the accumulator when playing.
- Every fifth batch is a boss wave (2/4/6… fuse fruit capped at 12) spawned deterministically around a safe ellipse with no RNG draws; normal batch countdown pauses while boss active. Fuse fruit never ladder-merge; boss+boss contact annihilates both (+25/pair, +50 clear bonus, countdown restarts on clear); boss timer expiry sets `status='over'`, `overReason='boss'` and emits `gameover` with `reason:'boss'`. Boss state, `overReason`, body `boss` flags and boss spawn specs are hashed/sanity-checked.
- Early dump sets `nextBatchTimer=0` only when playing, not in a boss wave, and `spawnQueue` is empty; otherwise rejects without changing the timer.
- Batches are drawn from the seeded RNG when scheduled; spawn specs and timers are hashed; a batch releases at most one fruit per `step` while `spawnTimer <= 0`.
- A merge-created fruit is countable when either parent was countable; merging two incoming fruit overhead stays incoming. Incoming fruit only become countable via rim entry, touching a countable fruit, or the 1 s fallback.
- A fruit can participate in at most one merge per fixed step; cascades happen on subsequent steps.
- If there are no overfull countable bodies, the timer is exactly 0. If the timer completes (epsilon-compared at 300 steps = 2.5 s), status is `over` and the board is frozen.
- No body position/velocity may become non-finite or leave the closed crate bounds after a step. The 24-iteration solver must keep settled dense piles from overlapping visibly (unit regression threshold <2 units) and settle spin/angle to rest.
- Floor impacts above `BOUNCE_THRESHOLD` rebound with `FLOOR_RESTITUTION`; walls/ceiling use `WALL_RESTITUTION`; low-speed/resting contacts do not bounce. Non-merging fruit-vs-fruit impacts above the threshold top up the attacking fruit's outward rebound to `FRUIT_RESTITUTION`.
- A merge above the rim must not reset the timer while the new larger fruit is still countable and overhanging; a vertical merge that leaves the new fruit fully below the rim resets it.
- Replay hashes include tilt, batch timers, RNG, pending spawn specs, `nextId`, `spawnTimer`, `accumulator`, and body `countable`/`touched`/`age`/pose/velocity/angle/spin.
- The 0.1 s danger presentation debounce lives only in `main.js`/`render.js`; the engine timer and `RULES.md` begin at the first overfull step.

## Browser tests (`tests/e2e/`, 29 tests)

Run with `npm run test:e2e`. `playwright.config.js` uses one Chromium project and an emulated 390×844 touch phone as the default. Specs load the built file directly through `file://` — there is no web server.

**Network guard:** `openGame`/`openDebug` in `tests/e2e/helpers.js` install a per-page route guard. Only the exact game document (with any `?query`/`#hash`) plus `data:`/`blob:` URLs are allowed; everything else (external URLs, relative file subresources) is aborted and appended to `blockedRequests(page)`. A top-level `test.afterEach` in both spec files asserts that list is empty after every test that used those helpers. Static build validation is a second, independent layer that rejects such references in source.

### `gameplay.spec.js` (20 tests)

1. **file:// self-containment + start dialog** — zero network requests, no console/page errors, no external elements, no debug DOM/hook, ladder canvas pixels, no overflow, start modal HUD/canvas are `inert`, start card owns Play + its corner Sound toggle and Tab cycles Play → Sound → Play, blocked requests empty.
2. **Debug inspector gating and buttons** — exists only with `?debug=1`; hook world (`W,H,TOP_Y,RIM_Y`), status, `setTilt` clamping, frozen tiers; backtick toggles panel; Run 1s/Batch/Game over buttons drive the real state.
3. **Pointer drag tilt + merge + HUD** — drag right/up tilts and releases springs to neutral, gravity direction reflects tilt, no pointer focus frame; controlled merge updates score/best/maxTier and HUD; HUD countdown format and batch badge.
4. **Batch countdown and upward tilt** — frozen stepping spawns batch 1, HUD timer matches snapshot and accessible label; freshly thrown fruit overhead stay incoming (`overfillTimer` 0, danger hidden); stepping past the countdown starts batch 2 (HUD badge, live announcement, pending spawns); upward tilt pulls bodies to the ceiling and starts the rot timer.
5. **Real touch drag tilt** — CDP touchStart/moves tilt the crate; touchEnd springs back.
6. **Bottom margin guard + second pointer isolation** — press/drag in the bottom margin leaves tilt at 0; a thumb resting in the margin (primary touch) does not block a second non-primary finger from starting a drag on the playfield; once a drag is active a second pointer cannot hijack it; release returns to neutral.
7. **Keyboard, auto-repeat, menu modal and focus behavior** — arrows/A/D/W hold tilt and spring back, `.kbd` outline appears; Right+Down form a normalized diagonal, auto-repeat keeps the other held key, releasing one key leaves the other active; repeat events ignored for pause/mute/Space; `P` opens the menu, freezes time and focuses Resume; focus cycles Resume → Start over → Recenter tilt → Sound → Resume, repeat Tab stays trapped; Escape resumes and returns focus to canvas; HUD inert toggles; Menu button + Resume with mouse; constant-label `aria-pressed` mute toggle with Sound label/icon swaps; AT-style `.click()` toggles without stealing focus; Resume returns focus so keyboard tilt works; Start over takes two taps and resets score/batches with the same seed.
8. **visibilitychange auto-pause** — hidden document pauses, opens menu, freezes time; Escape resumes.
9. **Game over/results/new best/Play again/persistence** — controlled merge, `forceGameOver`, checks result card values (score, best, biggest fruit, batches, `1 batch` pluralization, formatted time), New best badge, `aria-describedby` summary, `#live` announcement, inert background, over-dialog focus cycle, frozen time; Play again restarts with URL seed and best retained; reload restores best from `localStorage` (`fruitjumble.best.v1`).
10. **Blocked localStorage** — throwing Storage methods; merge, game over, results, Play again and mute still work without page errors.
11. **Real overfill timer + debounce** — `dangerDemo()` builds a deterministic three-Dragon tower; assertive `#alert` announces danger onset, pill hidden at 0.05 s, visible at 0.1 s, hidden when cleared, then real 2.5 s timer ends the game: “Clear the line!” pill, game over, Dragon fruit result, batches/time shown, no new best, hidden danger pill, cleared alert, pinned timer.
12. **Sound from start and game-over cards** — corner Sound toggles share `aria-pressed`/icon state with menu control, update label and announce via `#live`.
13. **Drag tilt rolls fruit into a merge** — places two cherries far apart on the floor, real mouse drag tilts right, both roll to the wall and merge (placed ids gone, merges increased).
14. **Device orientation sensor** — grants simulated `DeviceOrientationEvent.requestPermission`, first event calibrates neutral hold, gamma tip right tilts right, beta tip away lifts gravity up, returning to neutral levels out; `R` recenters (live announcement, zero tilt, keeps the phone hint, next event becomes the new baseline); sensor expires to neutral after ~900 ms without events.
15. **Same-step merge + game over** — sets the rot timer one fixed step short, adds a countable matching pair above the rim so the step emits both `merge` and `gameover`; asserts `#live` stays the complete “Game over. …” summary (not overwritten by the merge announcement), the over card shows, and the summary matches `aria-describedby`.
16. **Early dump card + Space** — frozen game: Next-batch button is `aria-disabled`/not actionable while batch 1 is still spawning and a forced click does not skip it; after the spawn queue drains the card shows the `»` chevron/`is-actionable`; clicking it dumps batch 2 on the next step with the batch announcement and `#2` badge; after the queue drains again, `Space` on the canvas dumps batch 3.
17. **Boss wave banner + clear** — jumping to batch 5 starts a 2-fruit boss wave (`bossActive`, `bossRound=1`) and disables early dump; spawned fuse fruit show the boss pill (remaining/time), amber HUD `Boss wave`/`!2` badge, and a stacked danger pill does not overlap the boss pill when both are live; normal batch countdown is paused; a controlled touching fuse-fruit pair annihilates (+25 per pair +50 bonus = 75), clears the wave, hides the banner, announces on `#live`, returns the HUD to `Next batch`/`#5` and restarts the countdown.
18. **Boss wave timeout** — a boss wave left unrun for `bossTimeLimit + 0.2` ends the run with `overReason='boss'`, boss timer pinned to 0, boss pill hidden, results eyebrow “Boss wave failed!”, live announcement prefixed “Boss wave failed. Game over.” and batch count preserved.
19. **Denied motion permission fallback** — `requestPermission` resolves `denied`; Play still starts immediately, `#hint-touch` shows “Drag to tilt the crate”, and pointer drag tilting works with no errors.
20. **Reduced motion FX** — context with `reducedMotion: 'reduce'`; a controlled merge keeps rings/text popups but `snapshot().fx` reports `reducedMotion: true`, `particles: 0`, `pops: 0`, `shaking: false` while score/HUD update.

### `visual.spec.js` (9 tests)

- **Fruit silhouette audit** — renders every tier offscreen and checks art extents against collision extents (0.96–1.10×, decorative tops ≤1.30R) plus rasterized body-vs-circle-union coverage (art outside collision ≤10%, collision outside body art ≤7%); 7 compound tiers audited.
- **Rot line visibility** — samples canvas pixels along the rim row: zero red line pixels during normal play, >20 during danger, zero again after `setOverfill(0)` while frozen.
- **390×844 phone** — start screen fit/inert/touch targets (incl. Next-batch card ≥44 px)/header spacing/no brand row/sound locations/start eyebrow-to-sound gap/bottom margin (`phone-start.png`); played demo board with real merges (score >10, merges >3), menu card (rot legend, touch targets incl. Recenter tilt) and game-over card (new best, batches, time) screenshots (`phone-play.png`, `phone-menu.png`, `phone-over.png`); boss wave banner + fuse fruit screenshot (`phone-boss.png`); frozen real danger warning screenshot (`phone-danger.png`) then real game over.
- **320×568 small phone** — start/menu fit without scrolling/clipping, start eyebrow gap, HUD countdown/`#N` badge/micro-labels fit and a 6-digit score fits, touch targets incl. Recenter tilt, bottom margin, hint clearance over the floor beam (`small-start.png`, `small-menu.png`, `small-play.png`); compact danger pill within stage and unclipped, debug panel moved to top leaving Play clear and Hide clickable.
- **1280×800 desktop** — centered framed app ≤430 px wide, no overflow, keyboard-mode notes visible and touch notes hidden (`desktop-start.png`, `desktop-play.png`).

Screenshots go to `test-results/screenshots/` (gitignored) and are taken with `animations: 'disabled'`. Tests use `expect.poll(snapshot)` / debug stepping / `waitFrames` instead of arbitrary sleeps; real waits are only used to prove frozen clocks don't advance, for the real rot timer, and for the 900 ms sensor stale-expiry check within the sensor test.

Visual review checklist when changing UI:

- Read `phone-start.png`, `phone-play.png`, `phone-menu.png`, `phone-over.png`, `phone-boss.png`, `phone-danger.png`, `small-start.png`, `small-menu.png`, `small-play.png`, `desktop-start.png`, `desktop-play.png`.
- Check the HUD (Score/Best/Next batch countdown + batch badge/Menu) fits on one row at 320 px, the start-card eyebrow clears the corner Sound toggle, no truncated labels, fruit art is distinguishable, the closed crate lid reads as a lid, primary button/logo/card-note contrast is strong, there is no permanent rot line during normal play, the menu legend explains the rot line, the danger pill/line appear only during the warning, cards fit without clipping, and no debug panel appears in normal mode.
- Debug mode adds a bottom inspector that can cover the lower crate on taller phones. Press `` ` `` or click **Hide** before taking review screenshots. On 320×568/short screens it moves to the top of the stage automatically.

## Debug mode

Open `index.html?debug=1` (optionally `&seed=YOUR_SEED`). Debug mode creates on demand:

- **Inspector panel** with FPS, state, simulated time, score, best, body count, overfull count, rot timer, pending spawns, batch count, next-batch timer, tilt, gravity direction, merges and seed. Buttons: **Run 1s** (deterministic `engine.run`), **Batch** (`nextBatch` — schedules the next batch immediately), **Danger** (`dangerDemo` — deterministic reset to a three-Dragon tower and 0.25 s advance), **Game over**, **Hide `` ` ``**. It sits at the bottom of the stage on normal phones, moves to the top of the stage under `max-width:380px` or `max-height:640px` (so Play/Hide stay reachable at 320×568), and is fixed top-left on ≥1000 px desktops.
- **Keyboard shortcut** `` ` `` toggles the panel.
- **`window.__fruitJumble`** hook. Both the panel DOM and hook are created only inside `debug.init()`, which `main.js` calls only when `debug=1`. Normal play has no `#debug-panel` element and no global hook.

### `window.__fruitJumble` API

| Call | Returns / effect |
|---|---|
| `snapshot()` | Plain serialisable view: `status`, `time`, `score`, `best`, `batches`, `bossRound`, `bossActive`, `bossTotal`, `bossRemaining`, `bossTimer`, `bossTimeLimit`, `overReason`, `merges`, `maxTier`, `tiltX`, `tiltY`, `gravityX`, `gravityY`, `nextBatchTimer`, `batchInterval`, `pendingSpawns`, `overfillTimer`, `overfillRemaining`, `rngState`, `nextId`, `seed`, `accumulator`, `frozen`, `fx` (`{reducedMotion, particles, rings, texts, pops, shaking, chain}`), `overfullCount`, `bodies[]` (id, tier, rounded x/y/vx/vy, r, angle, spin, boss, countable) |
| `newGame(seed?)` | Replaces state with a fresh `ready` game (shows start card); default seed `debug-<n>` |
| `start()` | `beginPlay()` on a ready game (starts batch 1) |
| `pause()` / `resume()` | Same transitions as the UI, including overlays/focus/audio |
| `setTilt(x, y)` | Sets/clamps engine tilt directly and pins it until a user input or a new game; returns `{x, y}` |
| `step(seconds)` | Runs exact fixed steps via `engine.run`, processes events/UI, clears transient FX when ≥0.1 s, returns `snapshot()` |
| `nextBatch()` | Calls `engine.forceNextBatch(state)` (playing only, no active boss wave) and updates HUD/boss pill; returns `{index, count, interval, boss, bossRound}` or `null` |
| `clearSpawns()` | Debug/test helper: drops queued spawns, resets `spawnTimer = 0` and resets the next-batch timer to `BATCH_BASE_INTERVAL`; leaves existing bodies and any active boss wave; returns `snapshot()` |
| `clearBodies()` | Debug/test helper: clears all bodies and queued spawns, resets `spawnTimer = 0` and next-batch timer to `BATCH_BASE_INTERVAL` (used to isolate board setups); returns `snapshot()` |
| `addFruit(tier, x, y, opts?)` | Low-level body placement clamped inside the crate; updates maxTier for non-boss bodies; returns `{id,tier,x,y,boss}` |
| `addBossFruit(x, y, opts?)` | Places a fuse/boss body (`BOSS_TIER`, `boss:true`, countable by default) clamped inside the crate; returns `{id,tier,x,y,boss}` |
| `setOverfill(seconds)` | Writes the timer directly (clamped 0–2.5) and refreshes the danger DOM; warning only shows at ≥0.1 s |
| `dangerDemo()` | Playing only. Deterministic demo reset: clears bodies/score/merges/rot timer/boss state/`overReason`, drops queued spawns, sets `spawnTimer=0` and `nextBatchTimer=BATCH_BASE_INTERVAL`, raises `maxTier` to at least 12, spawns a 3-Dragon tower and runs 0.25 s (batch count, time and tilt are left as they were); used by danger/game-over tests and screenshots |
| `forceGameOver()` | Ends an active/paused game through the real `endGame()` UI path (dialog/results tests); does not test the timer itself |
| `freeze(value)` | Debug-only hold: pauses/resumes tilt smoothing, physics and FX advance in the realtime rAF loop (rendering/UI keep running; even over-state FX freeze) for deterministic inspection/screenshots; reset on new game; `step`/`setTilt` still work explicitly |
| `world`, `config`, `tiers`, `version` | Frozen `WORLD`, frozen `CONFIG`, frozen array of frozen tier copies (each `{id,name,r,weight,color,dark,light}`), and engine version |

Notes:

- `step(seconds)` and `addFruit` are for controlled tests and debugging; `step` advances the real engine including batch countdowns and spawns, bypassing only wall-clock time and live input.
- While `freeze(true)` is active, realtime input smoothing is skipped: `setTilt` writes engine tilt directly and debug steps use it. `setTilt` is pinned until a user input, new game, recenter, or live sensor event. Call `freeze(false)` to return to live input.
- Real-time tests should prefer pointer/keyboard/deviceorientation interactions or `dangerDemo` + real waiting for timer behaviour; the danger warning only appears after `overfillTimer >= 0.1` s.
- With `?seed=...`, Play again and Start over reuse that seed. Without it they generate a fresh `Date.now`/`Math.random` seed.
- The panel is above overlays in z-index. On small screens it moves to the top; helpers hide it with `` ` `` via `hideDebugPanel(page)`. When hidden, only the backtick shortcut reveals it again.

## Simulator (`tools/simulate.mjs`)

The simulator loads the exact engine in Node and plays full games with a deterministic tilt bot (`tools/lib/bot.mjs`, version `tumble-v2`). Game `i` uses seed `<seed>-<i>`. Every 24 fixed steps (0.25 s) the bot evaluates candidate tilt inputs from `engine.gravityDir`: near danger it picks the most downward direction biased toward the crate centre; during a boss wave (and safe) it sweeps a deterministic 0.6 s jostle cycle of right/left/down tilts to roll fuse fruit together; otherwise it scores candidates by how well their gravity aligns with the axis of every same-tier pair, weighted by closeness, tier and how quickly the leading fruit pins against a wall/floor, and penalises upward gravity.

```bash
node tools/simulate.mjs --games 25 --seed review
node tools/simulate.mjs --games 8 --seed tune --verbose
node tools/simulate.mjs --games 50 --seed balance --json > /tmp/fruit-jumble-sim.json
```

Options: `--games N` (default 25), `--seed TEXT` (default `sim`), `--max-time SEC` (default 300), `--json`, `--verbose`/`-v`, `--help`. Missing values, non-positive/non-numeric counts/times and unknown flags fail with a `simulate:` error and non-zero exit code.

Output summary (example from `--games 25 --seed review`, bot `tumble-v2`):

```text
Fruit Jumble simulator — bot tumble-v2
games 25  seed base "review"  finished 25/25  failures 0  (… ms)
time s   min 95.3  median 189.6  mean 185.4  max 289.2
score    min 587  median 2356  mean 2357.3  max 4379
batches  min 10  median 25  mean 25.2  max 40
boss     min 2  median 5  mean 5  max 8
merges   min 65  median 217  mean 214.3  max 379
top tier histogram: Apple:9  Pear:12  Orange:1  Pineapple:3
```

(These numbers are an example, not a hard threshold. `elapsedMs` appears only in the human-readable timing line, never in JSON.)

What to look for after tuning:

- **Failures = 0**: every game ends in `over` before `--max-time`, and runtime sanity checks over every step plus final checks find no non-finite values, spin beyond `MAX_SPIN`, wall/ceiling/floor escapes, invalid tilt, bad spawn/boss specs, invalid boss counters/`overReason` or invalid timer. Each problem is prefixed with its step and sets a non-zero exit code.
- **Reasonable length**: the tilt bot lasting roughly 2–3 minutes (20–30 batches) means batches, merges and the rot line are balanced for an endless run. A dramatic rise/fall flags gravity, batch or overfill regressions.
- **Merge rate**: merges should be a large fraction of spawned fruit (most fruit eventually merge); near-zero merges means the bot/tilt or physics broke. Score should correlate with top tier.
- **Boss waves**: the bot should clear every boss wave it meets (jostle cycle) and show `boss` counts of roughly 2–8; a game ending early with `overReason='boss'` means the bot/tilt or fuse collision broke.
- **Top tiers**: `tumble-v2` reliably reaches Apple/Pear and occasionally Pineapple (3 of 25 in the example run); Watermelon/Dragon fruit remain aspirational goals for humans. If a change makes Apple/Pear disappear, investigate.
- **Determinism**: `--json` output is byte-identical for the same command/seed (verified by unit test). A diff points to hidden randomness or iteration-order dependence.

The simulator never writes files. With the 24-iteration solver, compound-silhouette work and per-step sanity checks, 25 games take roughly 2–3 minutes on a laptop (1–2 games ~5–10 s).

## Replay and fixtures (`tools/replay.mjs`, `tools/lib/replay-runner.mjs`)

A fixture is JSON containing:

- `version: 1`, non-empty `description`, `seed` (non-empty string), `bot` (must equal the current `BOT_VERSION`, `tumble-v2`), `fixedDt: "1/120"`, `maxSteps` (positive integer);
- `actions`: list of `{step, tiltX, tiltY}` tilt changes, sorted by step, non-negative integer step `< maxSteps`, finite `tiltX`/`tiltY` in `[-1, 1]`. Step `N` means the tilt is applied at the start of the Nth fixed step, before physics advances;
- `expected`: **exactly** `status` (must be `"over"` for a full-game fixture), `steps`, `score`, `batches`, `bossRound`, `merges`, `maxTier`, `time` (4 dp), and `stateHash`; no missing or extra keys.

The state hash (`cyrb53:<hex>`) covers every deterministic gameplay field: status, score, batches, bossRound, bossActive, bossTotal, bossRemaining, bossTimer, bossTimeLimit, merges, maxTier, time (6 dp), overfill timer (6 dp), overTime, overReason, RNG state, tiltX/tiltY (3 dp), nextBatchTimer, batchInterval, accumulator, nextId, spawnTimer, spawnQueue specs (tier, x, boss y, vx/vy/spin 3 dp, boss flag), and for each body in array order: id, tier, x/y/vx/vy/angle/spin (3 dp), `boss`, `countable`, `touched`, and age (6 dp). Cosmetic effects, wall-clock values and DOM state are the only things excluded.

Verification fails on schema errors (including missing/invalid `description`, wrong `bot` version, wrong metadata, out-of-range tilt), any expected-field mismatch, any action not executed (`actionsRun`), or any runtime sanity problem sampled on any step. A hollow `{}` fixture, a missing `stateHash`, a trailing unreachable action or a transient NaN all fail non-zero. Library callers can pass `verifyFixture(fixture, {onAfterStep})` to inject transient corruption in tests; this covers the `runtimeSanity` branch.

Why this exists:

- It pins tilt physics, batch RNG/timers, merge and exemption semantics independent of canvas/UI.
- `tests/unit/replay.test.js` fails when any deliberate or accidental engine change alters outcomes. Fix the regression, or regenerate the fixture deliberately and document why.
- If you change the bot heuristic, increment `BOT_VERSION` in `tools/lib/bot.mjs` (single constant used by fixtures) and note it in the fixture.

Typical workflow for an intentional engine change:

```bash
npm run build
npm run test:unit                 # replay test will fail if outcomes changed
node tools/replay.mjs --write-fixture tests/fixtures/smoke-replay.json --seed fixture-smoke-1 --max-time 300
node tools/replay.mjs --fixture tests/fixtures/smoke-replay.json
node tools/simulate.mjs --games 25 --seed review
npm test
```

The committed fixture was regenerated for the early-dump and boss-wave feature changes plus the `tumble-v2` bot (boss jostle heuristic, boss/overReason state and hash fields, boss spawn specs). Current outcome: `over`, steps 26305, time 219.2083 s, batches 30, boss 6 waves, merges 264, score 2956, top Pear, 405 tilt actions, `stateHash=cyrb53:6413b3d751bcf`.

`makeFixture`/`--write-fixture` validate options (`--max-time` finite >0, non-empty seed), require the recorded run to end in `over` and pass runtime/final sanity, self-verify the generated fixture, and only then write the file. Invalid CLI options or missing values exit non-zero with a `replay:` message.

## Screenshots and manual review

After `npm run test:e2e`, inspect `test-results/screenshots/`. They are gitignored, so each run refreshes them. For a quick ad-hoc browser check without writing tests, use Playwright in a Node one-liner or `node tools/serve.mjs --debug` and a normal browser (`` ` `` toggles the debug panel).

Manual sanity pass worth doing when touching input/render/UI:

1. Open `index.html` directly on a phone-sized viewport and on desktop.
2. Drag right/left/up/down and release; try slowly and quickly; confirm pointercancel and releasing outside the canvas (pointer capture) spring back to neutral; rest a second finger/palm and confirm it cannot hijack; drag while paused does nothing; try dragging from the bottom margin.
3. On a real phone over HTTPS/LAN, confirm the orientation permission prompt (iOS) appears before batch 1 starts, neutral calibration at Play, tipping left/right/up tumbles fruit, Menu → Recenter tilt and `R` re-zero the hold, pausing/resuming re-zeroes the hold, and drag input works with the “Drag to tilt the crate” hint if permission is denied.
4. Check the batch countdown/badge update, a new batch dropping in with the Batch sound, merges scoring, and the rot line/pill countdown; confirm merging the top fruit or tilting it down saves the run. On 320×568 confirm the danger pill fits and the start eyebrow clears the Sound button.
5. Check reduced-motion mode: no shake/heavy particles/animated danger dashes, danger and game-over still readable.
6. Check zoom/text-size on the smallest layout: no HUD truncation for score/best/countdown/badge; pinch zoom still allowed on the page (canvas itself suppresses page gestures).
7. Open with browser storage disabled/private mode: best and mute still work for the session and nothing throws.

## Adding tests and tools

- **New rule or physics behavior**: add a focused test in `tests/unit/engine.test.js`. Prefer hand-placed bodies with `engine.addFruit` and the `playing()` sandbox helper (clears automatic batches) for exact merge/timer setups; use `autoPlaying()`/`engine.step` loops for batch tests; use `engine.run(seconds)` for exact simulated time.
- **New UI behavior**: add a Playwright test in `gameplay.spec.js` using test IDs (`play`, `score`, `best`, `next-name`, `batch-num`, `rot-legend`, `resume`, `restart`, `again`, `over-score`, `over-best`, `over-biggest`, `over-batches`, `over-time`, `game`) and helpers in `tests/e2e/helpers.js`. Do not use arbitrary sleeps for engine state; use `expect.poll(snapshot)`, `debug.step`, interactive waits, or `waitFrames`. Use `clearSpawns()` when a test needs an isolated board from the live loop.
- **New layout breakpoint**: extend `visual.spec.js` with a new viewport, assert no overflow/fit/touch targets/overlaps and save a clearly named screenshot (`animations: 'disabled'`).
- **New debug capability**: add it to `src/js/debug.js` + `debugApi` in `src/js/main.js` only, keep it debug-only, document it here and in `README.md`/`AGENTS.md`, and cover it if tests use it.
- **New build validator**: export it from `tools/build.mjs`, use it in `buildHtml()`, and add both accept/reject cases in `tests/unit/build.test.js`. New `src/js/*.js` files must be added to `JS_ORDER` or the build fails with a manifest mismatch.
- **New CLI tool**: put it in `tools/`, import shared engine/bot/replay helpers, support `--help`, validate flags and missing values, exit non-zero on failures, and add a smoke test in `tests/unit/tools.test.js`.

## Known testing gaps

- Only Chromium is automated; Safari/iOS and Firefox are untested. Device orientation is tested by dispatching synthetic `deviceorientation` events with granted/denied permission stubs, not on physical hardware; real permission prompts, sensor noise and landscape handling need manual phone checks.
- CI (`.github/workflows/pages.yml`) runs `check:build` and the unit suite on pushes and PRs, but does not run Playwright E2E; run `npm run test:e2e` locally or in a browser-equipped CI job.
- No test uses real audio output; audio methods are wrapped so failures cannot break gameplay, and mute UI state is tested.
- Canvas pixel content is smoke-checked (ladder ink, rot line visibility, held-fruit silhouettes via the art audit); visual quality is judged from screenshots.
- The tilt bot is not a skilled human; simulator metrics are regression/tuning signals, not a guarantee of human difficulty.
- Playwright mobile emulation uses desktop Chromium touch events; real-device safe-area insets and notches are approximated via CSS `env()` rules.
- Contrast was audited by calculation and visual review rather than an automated axe/contrast suite.
- There is no automated frame-time budget; offscreen scene/fruit caching reduces per-frame work, but low-end physical-device performance should still be spot-checked manually.
