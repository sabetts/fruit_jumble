# AGENTS.md — working on Shake It

Read this before changing code. It is the short map for future agents. Exact mechanics live in
[`docs/RULES.md`](docs/RULES.md); the testing/tooling handbook is in [`docs/TESTING.md`](docs/TESTING.md).

## What this is

Shake It is a portrait-first, single-player tilt-and-tumble fruit-merge physics game. A big batch of fruit is thrown into a closed wooden crate; you tip your phone (or drag / use arrow keys) to tilt gravity and tumble matching fruit together before the next batch arrives on a countdown. It compiles from small, dependency-free source files into **one self-contained `index.html`** that runs directly from disk or any static host. There is no backend, framework, bundler, runtime package, external asset, font, CDN, analytics, account or network call. Keep it that way unless the user explicitly changes the product direction.

Primary product goals, in order:

1. A first-time phone player understands “tip/tilt to tumble fruit, match two of a kind, survive the next batch” immediately.
2. Tipping, tumbling, merging and batch arrivals feel juicy and responsive on a phone.
3. The rot line / bin-full rule and the next-batch countdown are clear, fair and visibly warned before a run ends.
4. One file works offline on ordinary phones, small screens and desktop; drag and keyboard always work as fallbacks if orientation sensors or permission are unavailable.
5. Rules are deterministic and testable; debugging and tuning tools are committed alongside the game.

## First commands

```bash
npm install                       # dev dependency only (@playwright/test)
npm run build                     # src/ -> index.html (commit the result)
npm run test:unit                 # engine/rules/RNG/replay/build/tools — fast, no browser (79 tests)
npm run test:e2e                  # Playwright phone/small/desktop tests + screenshots (25 tests)
npm test                          # check:build + unit + e2e (does not rewrite index.html)
npm run test:all                  # build then test
npm run simulate -- --games 25 --seed sim
npm run fixture                   # verify tests/fixtures/smoke-replay.json
npm start                         # build + serve http://127.0.0.1:8080/
```

First-time browser setup may need `npx playwright install chromium`, or set `PLAYWRIGHT_BROWSERS_PATH` to an existing Playwright browser cache. Screenshots land in `test-results/screenshots/` (gitignored).

## Architecture map

| Path | Responsibility |
|---|---|
| `src/index.template.html` | HTML shell: compact single-row HUD (Score/Best/Next batch countdown + `#N` batch badge/Menu button, no brand row), stage canvas, danger pill, hint, start/menu/game-over dialog cards (menu holds the Rot line legend, Resume, Start over, Recenter tilt and Sound toggle; start/over cards have a compact corner Sound toggle), assertive alert + polite live regions. No debug markup; build markers `<!-- INLINE_STYLES -->`, `<!-- INLINE_SCRIPTS -->`. |
| `src/styles.css` | Phone-first design system, overlays, debug panel, safe areas, reduced motion. |
| `src/js/tiers.js` | Fruit ladder: ids, names, radii, colors, batch weights, merge points, and collision silhouette circles (`SHAPES`). |
| `src/js/rng.js` | Explicit-state mulberry32 (`rngState` on game state), seed hashing, weighted pick. |
| `src/js/engine.js` | Pure deterministic rules: `createGame`, `start`/`pause`/`resume`/`togglePause`, `setTilt`/`gravityDir`, batch scheduling/spawning (`forceNextBatch`, `batchSizeFor`, `batchIntervalFor`), `addFruit`, `step`, `advance`, `run`, `countOverfull`. Owns `WORLD`, `CONFIG`, fixed timestep, closed-crate boundaries, compound-circle silhouette collisions, merges, score, rot timer. |
| `src/js/fx.js` | Cosmetic-only particles, merge scale pops, pop rings, floating score/combo text, screen shake. May use randomness and real time; never feeds the engine. |
| `src/js/audio.js` | Zero-asset Web Audio synth blips; lazy context, gesture unlock, mute-safe. |
| `src/js/render.js` | Canvas renderer: procedural paper/closed crate with lid, rot line only during danger, procedural fruit art for all 13 tiers, preview/ladder/result-fruit canvases, offscreen scene/sprite caches. |
| `src/js/debug.js` | Creates the debug panel on demand and wires `window.__shakeIt`; `init()` is called only for `?debug=1`, so normal play has no debug DOM or globals. |
| `src/js/main.js` | App loop, tilt input (device orientation with calibration/permission, drag, keyboard), HUD/DOM, overlay cards (menu pause/resume/start over/sound), focus trap, audio/fx dispatch, persistence, debug API. |
| `tools/build.mjs` | Reads template + CSS + JS in `JS_ORDER`, inlines, validates, writes `index.html`; `--check` verifies freshness. |
| `tools/serve.mjs` | Dependency-free server for `/`, `/index.html`, `/health` (does not expose source). |
| `tools/simulate.mjs` + `tools/lib/` | Deterministic tilt bot, replay recorder/replayer, state hash, fixture helpers, simulator CLI. |
| `tools/replay.mjs` | Fixture verify/record/summary CLI. |
| `tests/unit/` | Node tests: tiers/RNG, engine, fx, build, replay, tools/server. |
| `tests/e2e/` | Playwright gameplay and visual/layout specs loading `file://.../index.html` directly. |
| `tests/fixtures/smoke-replay.json` | Full tilt-bot game: seed, tilt actions `{step,tiltX,tiltY}`, expected final metrics + state hash. |
| `docs/` | `RULES.md`, `TESTING.md`, `REVIEWS.md`. |

Load order in `tools/build.mjs#JS_ORDER` is explicit:
`tiers.js → rng.js → engine.js → fx.js → audio.js → render.js → debug.js → main.js`.
If a source file needs another at load time, put it later in this list and update the order test.

## Non-negotiable invariants

### Engine and determinism

- `src/js/engine.js` is pure data + fixed-step logic. No DOM, canvas, wall clock, `Date.now`, `performance.now`, `Math.random`, storage or network. The browser loop, Node tests, simulator and replay tool all call the same engine.
- RNG state lives in game state (`state.rngState`) and is the only source of gameplay randomness (batch tier/spawn draws). Equivalent seeds and tilt scripts must produce identical states and state hashes.
- Fixed step is 1/120 s. `advance(state, dt)` is the capped realtime accumulator (0.1 s max delta, 12 max steps per frame); the browser loop passes raw rAF delta to it and lets the engine clamp. `run(state, seconds)`/`step(state, dt)` are exact fixed-step helpers for tools/tests/debug.
- World constants (`WORLD.W=448, H=772, LEFT=42, RIGHT=406, TOP_Y=24, RIM_Y=178, FLOOR_Y=730`) and `CONFIG` values are gameplay. Changing them changes difficulty, replay fixtures and tests deliberately. The crate is closed on all four sides (floor, left/right walls, ceiling).
- Tilt input is gameplay state: `state.tiltX`/`state.tiltY` clamped to `[-1, 1]`; `(0,0)` is straight-down gravity. `gravityDir(tx, ty)` maps continuously: `roll = tx * TILT_ROLL (π/3)`, `gx = sin(roll)`, `gy = cos(roll) * (1 + ty * TILT_PITCH_GAIN (1.5))`, normalized and multiplied by `GRAVITY` 2100. `ty > 0` steepens down, `ty < 0` lifts toward the ceiling — no sign-flip discontinuity at straight up. Tilt is hashed.
- Batches: `createGame` is `ready` with `batches=0` and empty `spawnQueue`; `start()` schedules batch 1. `batchSizeFor(n) = min(BATCH_MAX_SIZE 14, BATCH_BASE_SIZE 8 + floor((n-1)/BATCH_SIZE_STEP_EVERY 3))`; `batchIntervalFor(n) = max(BATCH_MIN_INTERVAL 4.5, BATCH_BASE_INTERVAL 9.5 - (n-1)*BATCH_INTERVAL_DECAY 0.3)`. `scheduleBatch` advances RNG for every spec in order: tier (weighted 0–4), x within side bounds minus `SPAWN_SIDE_PAD` 6, vy in `[SPAWN_VY_MIN 120, SPAWN_VY_MAX 420]`, vx jitter ±`SPAWN_VX_JITTER` 140, spin jitter ±`SPAWN_SPIN_JITTER` 5; resets `nextBatchTimer=interval`, `batchInterval=interval`, replaces `spawnQueue`, sets `spawnTimer=0`. `forceNextBatch` only works while playing. In `step`, timer `<=0` schedules the next batch (emitting `{type:'batch', index, count, interval}`); then if `spawnQueue` non-empty, decrement `spawnTimer -= dt` first and if `<= 0` release one body at `y = TOP_Y + SPAWN_TOP_PAD 4 - tierExtent(angle 0).minY` with `countable=false`, `touched=false`, `age=0`, emit `{type:'spawn', bodyId, tier, x, y, batch}`, add `spawnTimer += SPAWN_STAGGER 0.085` (carry remainder: gaps alternate 10/11 steps averaging 0.085 s), and update `state.maxTier` if the spawned tier is highest. The first batch does not emit a `batch` event.
- Fruit tiers are strictly increasing in nominal radius; the first five are dealable with weights summing to 100; Dragon fruit (tier 12, the largest tier) never merges. Merge scoring is `t*(t+1)/2` for the resulting tier.
- Fruit spin is hard-clamped to `±MAX_SPIN` (12 rad/s), decays at `SPIN_DRAG` 6/s, is wrapped to `(-π, π]` each step, and floor contact rolls toward `vx/r` once per step only above `SPIN_ROLL_DEADZONE` 4 u/s (otherwise toward 0; never accumulate a spin kick per solver iteration). Contact spin nudges only apply when tangential slip exceeds `SPIN_CONTACT_THRESHOLD` 40 u/s, so resting-pile micro-jitter cannot keep fruit rotating forever; the dense settled-pile regression asserts settled spin and angle drift go to ~0. For compound tiers (Strawberry, Lemon, Banana, Pear, Pineapple, Watermelon, Dragon fruit) spin advances `angle` and therefore rotates the collision silhouette: it is gameplay state (hashed), not cosmetic. Contacts apply linear impulses at body centers plus the small spin nudges/rolling blend; there is no torque-coupled rigid-body angular solver.
- `render.WORLD_BOTTOM_MARGIN = 40` CSS px is reserved below the fitted world so a thumb resting at the bottom does not hide floor-level fruit; the canvas still fills the stage with dotted paper in that margin. Pointerdown in that margin (or extra letterbox band below the fitted world) is ignored so a resting thumb cannot tilt the crate.
- Floor impacts faster than `BOUNCE_THRESHOLD` (110 units/s) rebound with `FLOOR_RESTITUTION` 0.38; side walls and ceiling use `WALL_RESTITUTION` 0.12; pair collisions keep `RESTITUTION` 0.08. Low-speed/resting contacts do not bounce, so dense piles still settle.
- Non-merging fruit-vs-fruit contacts above `BOUNCE_THRESHOLD` record the attacker from iteration-0 outward velocities and, after the solver, merges and merge shockwave, top up its outward normal rebound to `FRUIT_RESTITUTION` 0.30 of approach speed. Merge-consumed bodies are skipped. Same-tier contacts below Dragon fruit merge and skip this bounce; fast Dragon-fruit-to-Dragon-fruit contacts still bounce because Dragon fruits (tier 12, the top tier) never merge.
- A merge pops the new fruit upward on screen (`MERGE_POP` 230 scaled by radius) and applies a deterministic outward velocity shockwave to nearby surviving bodies in id order (`MERGE_BLAST_REACH` 60 / `MERGE_BLAST_IMPULSE` 230). Both feed the state hash; fixture changes are intentional when these are tuned. Merge clamping uses the rotated silhouette extents against all four crate boundaries.
- A fruit can be consumed by at most one merge per fixed step. New merge fruit are appended after survivors with increasing ids; cascades happen on later steps. Mutating `state.bodies` order can affect hash/tests.
- **Incoming exemption:** batch-spawned fruit start non-countable. They become countable when their silhouette top is fully below the rim (`y + ext.minY >= RIM_Y` via `engine.bodyExtents`), when they touch an **already-countable** fruit (`if (a.countable) b.touched = true; if (b.countable) a.touched = true`), or after the 1 s fallback. Two incoming fruit bumping/merging overhead stay exempt. Merge-created fruit have `countable = a.countable || b.countable` (countable merge → countable immediately; incoming + incoming overhead → still incoming) and `age = max(a.age, b.age)` so an incoming merge does not restart the 1 s fallback. Batch spawning updates `maxTier` as well as merges/addFruit. `run()` clears the accumulator only while `playing`, leaving paused/ready/over states byte-identical. `addFruit` defaults countable true for tests/debug; `reset` tests use a sandbox helper (`nextBatchTimer = 1e9`, empty `spawnQueue`, `batches = 0`).
- **Overfill / rot line:** after each step’s merges, if any countable body has silhouette top above the rim (`y + ext.minY < RIM_Y`), add `dt` to the shared `overfillTimer`; otherwise reset it to exactly 0. At `>= 2.5` (compared with a 1e-9 epsilon so 300 steps end at exactly 2.5 s), pin timer, set `status='over'`, record `overTime`, clear accumulator, emit exactly one `gameover` event. Frozen states ignore `step`/`run`; `forceNextBatch` returns null. `state.spawnQueue` is left frozen.
- UI danger presentation (pill, red pulse, pulsing danger line) appears only once `overfillTimer >= SI.render.DANGER_VISIBLE_AFTER` (0.1 s, exported once from `render.js` and read by `main.js`) so one-frame bobs don't flash a warning; the engine timer itself starts immediately.
- Collision silhouettes live in `tiers.SHAPES`: each tier is a union of 1–9 circles (center offsets in world units, radius), rotated by the body's `angle`. Single circles: Cherry, Grape, Lime, Peach, Orange, Apple. Strawberry = 3 circles; Lemon = 5-circle lens; Banana = 9-circle crescent; Pear = 2 circles; Pineapple = 7-circle capsule; Watermelon = 7-circle wide ellipse; Dragon fruit = 7-circle oval. Crowns, stems, leaves, caps and scales are decorative and non-colliding. `engine.tierExtents`, `bodyExtents` and `bodyCircles` are the geometry source of truth for tests/tools; the E2E audit checks both bounding extents and rasterized body coverage (art outside collision ≤10%, collision outside art ≤7%). `SIMPLE_TIER` only applies when the single shape circle is centered and radius equals `LIST[i].r`.
- Solver: 24 sequential-impulse iterations at 0.9 positional correction, slop 0.05. Simple 1-circle pairs take the fast path; compound pairs get a bounding-circle broadphase then solve every overlapping cross-circle pair sequentially. Boundary checks (left/right/ceiling/floor), final containment, merge spawn clamping, incoming countability and overfill use rotated silhouette extents (`minX/maxX/minY/maxY`). Compound bounce candidates compare all overlapping subcircle contacts at iteration 0 and keep the strongest approaching one. Regression tests enforce small settled shape overlaps on dense piles and settled spin/angle rest.
- The final containment pass after solver iterations keeps every body inside all four crate bounds. Do not remove it without adding an equivalent guarantee and updating tests.
- `addFruit` is a low-level/debug/test API; regular play creates fruit only through batch spawns and merges. It validates numeric integer tiers and finite coordinates and clamps inside the crate.

### Build and artifact

- `index.html` is generated and **committed**. Every commit that changes `src/` or `tools/build.mjs` must include the rebuilt artifact. `npm run check:build`/`npm test` fail on a stale artifact.
- The build stays deterministic and dependency-free: no bundler or minifier. `src/js/` files must exactly match `JS_ORDER` (orphans fail the build). Build validators reject inline `<style>`/`<script>` or meta-refresh in the template, any template `src/srcset/poster/data/action/formaction/background`, any `href` that isn't `data:`/`#`, inline `url(...)` (scanned with a quoted-attribute-aware tag extractor so `>` inside quotes cannot bypass it), CSS `@import`, `image-set()` or non-data `url()`, JS network/loading APIs (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, dynamic `import()`, `new Image`, `serviceWorker`, `createElement` of resource-loading tags, `setAttribute` of resource attributes), quoted protocol-relative URLs, and any absolute URL beyond the inline SVG favicon namespace (`http://www.w3.org/2000/svg`). Keep these guards and their negative unit tests.
- Debug hooks and the inspector DOM are created only inside `debug.init()` when `?debug=1`. Don’t put debug markup in the template or hidden debug data in normal DOM; use the debug panel/API.

### Client

- Input is tilt-first: main computes an input target each frame in priority order **active drag → held tilt keys → live device orientation → debug-pinned tilt → neutral**, smooths the applied tilt toward it at `TILT_SMOOTH_RATE = 16/s` (skipped while `debugFrozen`), and calls `engine.setTilt` before `engine.advance`. Real `setTilt` logic lives in the engine; main only translates input.
- **Drag:** pointerdown aims nothing and drops nothing; it starts a tilt drag from `(clientX, clientY)` (ignored if not playing, overlay open, a drag is active, or press is in the bottom margin — do not reject `isPrimary === false`, because a thumb resting in the margin can be the primary touch while a second finger drags on the playfield). `dragTiltX/Y = clamp((client - start) / DRAG_RANGE_PX 66, -1, 1)`; release/`pointercancel`/window blur cancels the drag, returning target to live sensor tilt if active, otherwise neutral. Only one active pointer owns tilt (`dragging`/`dragPointerId`); pointer capture is best-effort.
- **Keyboard:** `←/→`/`A`/`D` roll; `↑/↓`/`W`/`S` lift/steepen (`↑` = negative `tiltY`). Held key combos combine and normalize to magnitude 1; keys are canonicalized to lowercase ids so Shift/Caps cannot stick a key. Keys live in a set (cleared on blur, pause, new game, modal open); pressing a new tilt key cancels an active drag, while OS auto-repeat only re-asserts held keys and never cancels another key or an active drag. `R` recenters tilt during play. `P`/`Esc` opens the pause menu (or resumes from it), `M` mutes anywhere, Tab cycles within the open dialog (Start: Play→Sound; Menu: Resume→Start over→Recenter tilt→Sound; Over: Play again→Sound). Ignore `event.repeat` for pause/mute; repeat `Tab` while a dialog is open still runs the focus trap so it cannot escape.
- **Device orientation:** `requestOrientationPermission()` is called from the Play gesture. If the browser exposes `DeviceOrientationEvent.requestPermission()` (iOS), `beginPlay` waits for the promise (4 s safety timeout) before starting batch 1 and the countdown; `granted` attaches the `deviceorientation` listener, anything else marks `sensorState='denied'` and leaves drag/keys working. `DeviceOrientationEvent` may be undefined: guard with `typeof` → `sensorState='unavailable'`. The listener is attached once; the first valid numeric `(gamma, beta)` sets the neutral baseline. Afterwards `tiltX = clamp((gamma - baseGamma) / 28°, -1, 1)`, `tiltY = clamp((beta - baseBeta) / 28°, -1, 1)`; live sensor clears a debug-pinned tilt, and meaningful sensor tilt dismisses the hint. Baseline is reset on Play, Resume, `R`/Recenter and new game. Sensor input expires after 900 ms without events (`SENSOR_STALE_MS`). If `sensorState` stays `awaiting` for 1500 ms of play without a valid event, it becomes `unavailable` and the touch hint switches to “Drag to tilt the crate” (`#hint-touch`); any later valid event returns it to `active` and restores the tip hint. `sensorState` is `idle|pending|awaiting|active|denied|unavailable`.
- **Recenter:** `recenterTilt(announce)` (Menu **Recenter tilt** button or `R` while playing) zeros engine/current tilt and drag/key targets, clears the debug pin and sensor baseline, sets `awaiting` if the sensor listener exists, sets `renderDirty`, and announces “Tilt recentered. Hold your phone comfortably.” on `#live`.
- All overlay screens are real dialogs (`start`, `menu`, `over`). While one is open, `#hud` (stats/menu button) and `#game` are `inert`, and the focus trap cycles that card's buttons only. The `menu` card contains the Rot line legend, Resume, Start over (two-tap confirm, auto-disarms after 3 s), Recenter tilt and Sound; start and over cards each have a compact corner Sound toggle (no header sound/pause buttons, no brand row). Primary button gets initial focus; Resume/Escape/P closes the menu; Start/over dialogs must not close accidentally. On game over, set the card's `aria-describedby` summary (score, best, batches, time, biggest fruit) and announce it via `#live`; the results card line pluralizes `1 batch` vs `N batches`.
- HUD: Score, Best, Next batch countdown (`#next-name`, `d.xs` while playing/paused; `—` while ready; `0.0s` when over) and `#N` batch badge (`.batch-badge` with `#batch-num`; `#–` while ready). `#next-card` is `role="group"`; its aria-label is written only when it changes and includes batch and seconds. HUD Menu button is disabled unless `status === 'playing'` and sets `aria-expanded`. `handleEvents` plays `batch` audio and announces “Batch N incoming…”, plays `merge` fx/audio, coalesces same-step merge cascades into one polite `#live` message, and handles `gameover`. Danger onset/clear is announced through always-present `#alert` (`role="alert"`, “Clear the line! Fruit is above the rot line.”); the visual pill is `aria-hidden="true"`.
- Shared sound controls (start corner, menu full-width with visible “Sound on/off” label, over corner) use a constant `aria-label="Mute sound"` plus `aria-pressed` reflecting muted state; icons swap via attribute toggling and toggling announces Sound on/off via `#live`. Toggling Sound keeps focus on the button; Resume closes the menu and returns focus to the canvas.
- Input modality: `window` keydown/pointerdown capture listeners toggle `.kbd` on `#app`. Visible focus rings for buttons/canvas are scoped under `.kbd` (`.kbd .btn:focus-visible`, `.kbd .icon-btn:focus-visible`, `.kbd #game:focus-visible`) so touch first paint and pointer play never show a focus ring; the first keyboard event makes the current focus visible. `updateDanger`/`updateHud` guard per-frame DOM writes, `beginPlay` awaits permission before starting, and `tick` skips canvas rendering while `ready`/`paused` unless `renderDirty` (set on new game, overlay change, resize, recenter, debug mutations/freeze; over-state FX keep rendering). The renderer reuses a scratch body array for sorting.
- Pause on `visibilitychange` while playing; resume clears the frame clock so physics does not jump and re-zeroes the sensor hold.
- Hint copy: touch `#hint-touch` reads “Tip your phone to tumble · drag also tilts” while motion is pending/awaiting/active and switches to “Drag to tilt the crate” when permission is denied/unavailable; desktop pointer-fine shows “Drag or arrow keys to tilt”. It shows while playing, before 6 s, while not in danger, and until dismissed by any tilt input (drag, keyboard or meaningful sensor tilt); hidden while any dialog is open.
- Danger pill copy is “Clear the line!” (visual pill is `aria-hidden`; `#alert` carries the assertive announcement); game-over card eyebrow is “Bin's full!”. Use “Rot line” consistently in player-facing copy (start lede, menu legend, README, rules) for the fill line; there is no canvas text badge and no permanent playfield line — the dashed line is drawn only while the danger warning is active, and the menu legend explains it. Start-card copy says “Tilt the crate — tip your phone or drag” so desktop hover users are not told only to tip a phone.
- Viewport allows pinch zoom (no `user-scalable=no`); canvas uses `touch-action: none`, controls use `touch-action: manipulation`. `#app` reserves `env(safe-area-inset-bottom/left/right)`; the fixed compact header reserves the top inset.
- Contrast and size floors: primary buttons use the dark red gradient with `#fffaf0` text (≥4.5:1); `--coral` (`#c7352a`) is at least 4.5:1 on HUD/light cream surfaces and ≥4.3:1 on the deepest card gradient where it is used only for the large logo; `--red`/`.lede strong` is `#c22c3a` (≥4.5:1 for the small “pop” emphasis); `.card-note` is `#77564a`; don’t regress to light salmon/white. The start-card eyebrow text keeps ≥4 px clearance from the corner Sound button at 390 px and 320 px (`.start-eyebrow` padding + compact type under `max-height: 640px`). Micro-labels are ≥9.9–11 px (0.62–0.65rem), 6-digit scores fit at 320 px, and the `#N` batch badge/countdown fit at 320 px.
- `localStorage` reads/writes for best score and mute are wrapped in try/catch and must never break play (covered by E2E with throwing Storage). Best increases live with score; “new best” means exceeding best-at-start with score > 0. Keys: `shakeit.best.v1`, `shakeit.muted.v1`.
- Touch targets ≥44 CSS px (primary/menu dialog buttons 48–52 px). The HUD Menu button draws compact 36 px chrome with an `::after` pseudo-element expanding its hit area to 44 px; it sits on the same stats row to the right of Next batch with at least 4 px clearance and no overlap. No horizontal overflow at 320×568, 390×844 and 1280×800. Respect `prefers-reduced-motion` (no shake/heavy particles/animated danger dashes, but keep danger and all values readable).
- FX/audio failures must never throw into the game loop. Audio only starts after a user gesture (Play/pointer/key), or safely stays silent. Sound events: `start`, `batch`, `merge`, `pause`, `resume`, `gameover` (no drop sound; `deny` helper remains unused).
- Renderer draws fruit from engine bodies/state only; it never modifies engine state. Closed crate has full-height side walls, full-height inner back wall and a top lid beam; floor beam reads “SHAKE IT”; varied fruit silhouettes and the 1.30R + padding sprite cache are unchanged. Body art left/right/bottom extents must match `engine.tierExtents` (tolerance 0.96–1.10×) and decorative tops ≤1.30R; E2E silhouette audit enforces this. Static scene and per-tier sprites are cached offscreen keyed by pixel dimensions/scale; invalidate on view change. Preview canvases redraw on resize/new game. Shake shifts the cached scene over a static base so margins still fill.
- Debug panel is moved to the top of the stage under `max-width:380px` or `max-height:640px` so it never covers Play/Hide on 320×568; below 1000px it otherwise sits at the bottom. Panel buttons: Run 1s, Batch, Danger, Game over, Hide.

### Tests, tools and docs

- New behavior gets a test at the right layer: engine rule → `tests/unit/engine.test.js`; UI/input/timing → Playwright; build/tooling → `tests/unit/`. Tests must not depend on real sleeps for engine state; use `debug.step`, `expect.poll(snapshot)`, or the deterministic APIs. Real-timer tests (danger warning, game over) are acceptable where the timer itself is under test.
- E2E loads the built artifact via `file://`. Helpers in `tests/e2e/helpers.js` install a per-page request guard that allows only the game document (with query) and `data:`/`blob:` URLs and records anything else; tests assert the recorded list is empty via shared `test.afterEach`. Do not replace this with a dev server; it is the proof of self-containment. Static build validation is a separate layer and rejects relative/external subresources and network APIs.
- `.github/workflows/pages.yml` runs `npm run check:build` before `npm run test:unit` and `npm run build` on pushes/PRs so a stale committed artifact fails CI; deploy is skipped on PRs.
- `tools/simulate.mjs` must fail non-zero on non-terminating/broken games. `recordBotRun`/action replay check physics invariants on every step (non-finite, containment on all four walls, spin cap, tilt range, spawnQueue validity, timer range) and keep the first problems, so transient corruption fails even if the final state looks clean. `--json` output must stay deterministic (no wall-clock fields). After physics/tier/weight/batch/overfill tuning, run it and report length/score/batches/merges/top-tier/failure sanity in your summary.
- Fixtures are golden state hashes and are schema-validated strictly: exact expected key set (`status, steps, score, batches, merges, maxTier, time, stateHash`), `version`, `fixedDt`, non-empty `seed`, `bot === BOT_VERSION` (`tumble-v1`), non-empty `description`, positive integer `maxSteps`, sorted in-range action steps, finite `tiltX`/`tiltY` in `[-1,1]`, `expected.status === 'over'`, all actions executed, clean runtime sanity. `checkStateSanity` also checks body id uniqueness/tier validity/age, `maxTier >= body.tier`, spawn-spec x/vx/vy/spin bounds and `overTime`. The hash includes counters, timers, RNG, tilt, batch/spawn timers and specs, accumulator, `nextId`, and each body's id/tier/pose/velocity/angle/spin/`countable`/`touched`/`age`; collision shapes derive from tier + angle. Regenerate `tests/fixtures/smoke-replay.json` only for intentional engine/bot/RNG changes, and say why. If changing the bot heuristic, bump `BOT_VERSION` (single source in `tools/lib/bot.mjs`; fixtures must then be regenerated because schema requires the current version).
- CLI tools validate flags/values and missing option values, print usage with `--help`, and exit non-zero on bad input; `makeFixture` refuses non-terminating or insane runs and never writes a partial fixture. Server errors return a generic 500 without leaking paths; `/health` reports `{"ok":true,"game":"shake-it"}`.
- Keep `README.md`, `docs/RULES.md`, `docs/TESTING.md`, this file, debug API docs and simulator options in sync with code.
- Record independent review rounds (focus, findings, resolutions, status) in `docs/REVIEWS.md`.

## How to make common changes

### Add or retune a fruit tier

1. Edit `LIST` in `src/js/tiers.js`: unique `id`, display `name`, strictly increasing `r`, palette (`color`, `dark`, `light`), non-negative weight. Keep exactly five dealable fruit unless intentionally changing progression; weights must sum to 100. `MERGE_POINTS` is derived automatically. If the tier is not a plain circle of radius `r`, add matching circles to `SHAPES` (and use `engine.tierExtents` in geometry-dependent tests).
2. Add/extend its procedural drawing branch in `src/js/render.js` (`drawFruit`) so it is recognizable by shape/pattern as well as color, and so body extents match `tiers.SHAPES` at angle 0. No external images. Check it in the start ladder, preview and results card.
3. Update `tests/unit/tiers-rng.test.js` (counts, ordering, expected names/weights/radii, points) and any engine tests that use radii/indices or place big fruit near walls/rim/ceiling.
4. Update `docs/RULES.md` table and any copy/help text.
5. Build, regenerate the replay fixture (outcomes change), run unit + e2e + simulator, review screenshots.

### Tune physics, tilt, batches or overfill

1. Change constants only in `src/js/engine.js` (`CONFIG`/`WORLD`) unless the rule itself changes (then update `step` and tests).
2. Run `node --test tests/unit/engine.test.js`; adjust tests only where they encode old tuning (e.g., settle tolerances), never weaken invariants without a rules reason. The overfill tower tests stack 3 top-tier Dragon fruits using silhouette extents so the top one pokes above the rim; they also require the top fruit to fit below the ceiling.
3. Regenerate the replay fixture deliberately; run simulator with 25–100 games and inspect failures, lengths, scores, batches, merges, top tiers.
4. Build, run e2e (danger/game-over tests and screenshots), update `docs/RULES.md`, `docs/TESTING.md` example output if needed, `README.md` numbers and `AGENTS.md` invariants.

### Change UI, input or dialogs

1. Keep existing `data-testid` hooks (`play`, `score`, `best`, `next-name`, `batch-num`, `rot-legend`, `resume`, `restart`, `again`, `over-score`, `over-best`, `over-biggest`, `over-batches`, `over-time`, `game`) or update tests deliberately.
2. Update `src/index.template.html`, `src/styles.css` and `src/js/main.js` (and `render.js`/`fx.js` if canvas changes). Preserve focus trap, touch targets, ARIA labels, debug panel z-index behavior, sensor permission/calibration fallbacks and reduced motion.
3. Run `npm run test:e2e` and inspect every screenshot. Check 320×568, 390×844, 1280×800 for overflow, clipped text, layout overlap and focus outlines.
4. Add/extend tests in `tests/e2e/gameplay.spec.js` or `visual.spec.js`.

### Add a debug feature or tool

- Debug hooks live in `src/js/debug.js` + `debugApi` in `src/js/main.js`; keep them debug-only, document in `docs/TESTING.md` and `README.md`, and test when E2E relies on them.
- CLIs live in `tools/`, reuse `tools/lib/` helpers, accept `--help`, print clear summaries, exit non-zero on failure, and get a smoke test in `tests/unit/tools.test.js` when practical.
- Never add a new external service, package or asset for debugging.

## Review loop (required for substantial changes)

Subagent reviews are part of the workflow, not a formality.

1. When a milestone is runnable, launch independent reviewers in parallel with precise, read-only briefs and file paths. Typical focuses:
   - **Rules/physics/game-feel reviewer:** determinism, tilt mapping/input feel, solver stability in a closed crate, batch/merge/overfill edge cases, fairness of rot timer and incoming exemption, bot/simulator quality.
   - **Mobile UX/accessibility/visual reviewer:** inspect screenshots in `test-results/screenshots/` and HTML/CSS/main code for phone readability, orientation permission/calibration flow, drag/touch/focus/keyboard flow, dialogs, overflow, reduced motion, copy and visual hierarchy.
   - **Build/tooling/tests/docs reviewer:** artifact self-containment, build validation, test gaps/flakiness, debug-hook gating, tool docs and agent onboarding accuracy.
2. Ask reviewers to rank findings **blocker / major / minor** with `file:line` and a concrete fix. They report; they don’t edit files.
3. Fix every blocker and major finding yourself, adding a regression test where behaviour changes. Fix cheap minors; record consciously deferred minors in `docs/REVIEWS.md` and, where relevant, README’s known limitations.
4. Re-run `npm run build`, `npm test`, `node tools/simulate.mjs --games 25 --seed review`, and the fixture check. Re-brief reviewers on fixes/remaining items; iterate until they report only minor/nit issues.
5. Log each round in [`docs/REVIEWS.md`](docs/REVIEWS.md): focus, findings by severity, resolutions, verification, final remaining items.

## Definition of done

- [ ] `npm run check:build` passes and committed `index.html` matches a fresh `npm run build`.
- [ ] `npm run test:unit` and `npm run test:e2e` pass (`npm test`).
- [ ] `node tools/simulate.mjs --games 25 --seed review` shows finished games, zero failures and healthy length/batch/merge/tier stats.
- [ ] `npm run fixture` passes (or the fixture was deliberately regenerated for an intentional engine/bot change and documented).
- [ ] New behavior has appropriate unit/E2E coverage and no debug hook leaks outside `?debug=1`.
- [ ] Screenshots regenerated and reviewed on phone, 320×568 and desktop; no overflow/clipping/truncation.
- [ ] `README.md`, `AGENTS.md`, `docs/RULES.md`, `docs/TESTING.md` are accurate; `docs/REVIEWS.md` logs the final review round.
- [ ] Changes committed at logical points with descriptive messages; generated `index.html` included wherever source changed.

## Do-not-do list

- Don’t add a framework, bundler, TypeScript build, runtime dependency, backend, account system or network call “for convenience”, and don’t add relative/external subresources to the template/CSS/JS.
- Don’t load external images, fonts, audio files, CDNs or analytics; all art and sound are procedural/inline.
- Don’t put gameplay rules in the renderer, FX, UI or debug layer; the engine is the single source of truth.
- Don’t use `Math.random`, wall time, DOM or iteration-order non-determinism inside the engine; don’t let cosmetic FX mutate engine state.
- Don’t put debug markup/globals in normal play; `debug.init()` creates the inspector only for `?debug=1`.
- Don’t weaken the incoming exemption or rot timer to make a test or screenshot pass; fix the behaviour and test the real rule. The 0.1 s danger presentation debounce is UI-only.
- Don’t let a second pointer hijack tilt, or remove `inert`/modal focus handling/sound reachability/sensor fallbacks without equivalent accessibility coverage.
- Don’t use light salmon with white text or low-contrast coral; keep measured AA contrast on controls and readable CSS-pixel sizing.
- Don’t hand-edit `index.html`; edit `src/` and rebuild. Don’t commit source changes without the rebuilt artifact.
- Don’t let debug overlays cover gameplay in normal play; keep the debug inspector collapsible (`Hide`/backtick).
- Don’t use arbitrary long sleeps in E2E for engine state; use `debug.step`/`expect.poll`. Real waits are only for wall-clock UI timers under test.
- Don’t treat screenshots as pixel-diff sources of truth; assert layout/behavior and review them manually.
- Don’t regenerate fixtures silently without noting the intentional rule/RNG/bot change.
