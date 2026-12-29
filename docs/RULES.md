# Fruit Jumble rules

This is the authoritative rules reference for Fruit Jumble. Numeric constants below match `src/js/tiers.js`, `src/js/engine.js`, `src/js/main.js` and `src/js/render.js` (UI presentation constants).

## Summary

Single-player endless score attack. A big batch of fruit is thrown into a closed wooden crate. You tip your phone (or drag / use arrow keys) to tilt gravity and tumble the fruit together. Two fruit of the same tier pop into one fruit of the next tier. Batches keep arriving on a countdown — or early if you dump the next batch yourself — and every fifth batch is a boss wave of fuse fruit that must be jostled together and annihilated before a timer runs out. The run ends when countable fruit stays above the **rot line** for 2.5 seconds, or when a boss wave times out.

## Fruit ladder

| Index | Id | Name | Nominal radius | Batch weight | Points when created by a merge |
|---:|---|---|---:|---:|---:|
| 0 | cherry | Cherry | 14 | 34 | 0 (starting tier) |
| 1 | strawberry | Strawberry | 19 | 26 | 1 |
| 2 | grape | Grape | 25 | 19 | 3 |
| 3 | lime | Lime | 32 | 13 | 6 |
| 4 | lemon | Lemon | 40 | 8 | 10 |
| 5 | banana | Banana | 48 | 0 | 15 |
| 6 | peach | Peach | 57 | 0 | 21 |
| 7 | orange | Orange | 67 | 0 | 28 |
| 8 | apple | Apple | 78 | 0 | 36 |
| 9 | pear | Pear | 90 | 0 | 45 |
| 10 | pineapple | Pineapple | 102 | 0 | 55 |
| 11 | watermelon | Watermelon | 115 | 0 | 66 |
| 12 | dragonfruit | Dragon fruit | 124 | 0 | 78 |

- Only tiers 0–4 (Cherry, Strawberry, Grape, Lime, Lemon) are thrown in with batches. The weights sum to 100 and are sampled with the game's seeded PRNG.
- Merge points for resulting tier `t` are `t * (t + 1) / 2` for `t >= 1`, and 0 for tier 0.
- The largest tier (Dragon fruit, index 12) never merges further. Two touching Dragon fruits simply collide. Watermelons (index 11) merge into Dragon fruit.

## World and timestep

| Constant | Value | Meaning |
|---|---:|---|
| `WORLD.W`, `WORLD.H` | 448, 772 | Logical canvas/world units (the world is fitted above the bottom thumb margin) |
| `WORLD.LEFT`, `WORLD.RIGHT` | 42, 406 | Inner side walls; 364 units of usable width |
| `WORLD.TOP_Y` | 24 | Ceiling (inside of the crate lid) |
| `WORLD.RIM_Y` | 178 | Rot line / top of the safe crate area |
| `WORLD.FLOOR_Y` | 730 | Floor where fruit bottoms rest |
| `render.WORLD_BOTTOM_MARGIN` (UI) | 40 CSS px | Paper margin reserved below the crate so floor-level fruit clears the thumb |
| `FIXED_DT` | 1/120 s | Physics tick |
| `GRAVITY` | 2100 units/s² | Gravity magnitude along the tilt direction |
| `TILT_ROLL` | π/3 rad (60°) | Maximum sideways roll of gravity at full `tiltX` |
| `TILT_PITCH_GAIN` | 1.5 | Pitch strength of `tiltY` (steepens down for +1, lifts toward the ceiling for -1) |
| `TILT_LIMIT` | 1 | Clamp for both tilt input axes |
| `BATCH_BASE_INTERVAL` | 9.5 s | Countdown to the next batch at batch 1 |
| `BATCH_MIN_INTERVAL` | 4.5 s | Countdown floor |
| `BATCH_INTERVAL_DECAY` | 0.3 s | Countdown reduction per completed batch |
| `BATCH_BASE_SIZE` | 8 | Fruit thrown in batch 1 |
| `BATCH_SIZE_STEP_EVERY` | 3 | Batches per +1 fruit |
| `BATCH_MAX_SIZE` | 14 | Maximum fruit per batch |
| `BOSS_EVERY_BATCHES` | 5 | Every Nth batch is a boss wave instead of a normal fruit batch |
| `BOSS_BASE_COUNT` / `BOSS_COUNT_STEP` / `BOSS_MAX_COUNT` | 2 / 2 / 12 | Fuse fruit per boss wave: `min(12, 2 + (round - 1) * 2)` → 2, 4, 6, 8, 10, 12, 12… |
| `BOSS_TIME_LIMIT` | 20 s | Base countdown to clear a 2-fruit boss wave |
| `BOSS_TIME_PER_FRUIT` | 1.5 s | Extra time per fuse fruit above the base 2 (4 → 23 s, 6 → 26 s …) |
| `BOSS_MAX_TIME` | 35 s | Cap on the scaled boss countdown (reached at 12 fuse fruit) |
| `BOSS_PAIR_POINTS` | 25 | Score for annihilating a pair of fuse fruit |
| `BOSS_CLEAR_BONUS` | 50 | Bonus score for clearing the whole boss wave |
| `BOSS_MASS_SCALE` | 20 | Fuse fruit mass multiplier (`20 × r²`): heavy bodies that plow through ordinary fruit |
| `BOSS_TIER` | 3 | Collision silhouette reused for fuse fruit (Lime's circle, radius 32); custom art, not a ladder merge tier |
| `BOSS_RING_RY` / `BOSS_RING_PAD` | 150 / 6 units | Vertical radius and edge clearance of the ellipse on which fuse fruit spawn |
| `SPAWN_STAGGER` | 0.085 s | Average delay between fruit spawns within one batch (10/11 fixed-step cadence) |
| `SPAWN_VY_MIN` / `SPAWN_VY_MAX` | 120 / 420 units/s | Downward throw speed range |
| `SPAWN_VX_JITTER` | 140 units/s | Symmetric sideways throw jitter |
| `SPAWN_SPIN_JITTER` | 5 rad/s | Symmetric initial spin jitter |
| `SPAWN_TOP_PAD` / `SPAWN_SIDE_PAD` | 4 / 6 units | Spawn clearance from the lid and side walls |
| `SPIN_DRAG` | 6 /s | Exponential damping for spin/rotation |
| `MAX_SPIN` | 12 rad/s | Hard cap on spin magnitude |
| `SPIN_CONTACT_THRESHOLD` | 40 units/s | Minimum pair tangential slip before a contact imparts a spin nudge (stops resting-pile jitter from pumping spin) |
| `SPIN_ROLL_DEADZONE` | 4 units/s | Below this floor speed, rolling targets zero spin instead of `vx / r` |
| `FLOOR_RESTITUTION` | 0.38 | Rebound ratio for floor impacts above `BOUNCE_THRESHOLD` |
| `FRUIT_RESTITUTION` | 0.30 | Minimum rebound ratio for fast non-merging fruit-vs-fruit contacts |
| `WALL_RESTITUTION` | 0.12 | Rebound ratio for side walls and ceiling above `BOUNCE_THRESHOLD` |
| `MERGE_POP` | 230 units/s | Base upward pop for the new merged fruit (scaled by its radius) |
| `MERGE_BLAST_REACH` | 60 units | Base extra radial reach beyond touching; actual reach adds `0.85 * newRadius` |
| `MERGE_BLAST_IMPULSE` | 230 units/s | Base outward shove applied by a merge shockwave |
| `ENTER_FALLBACK` | 1.0 s | Incoming grace timeout |
| `OVERFILL_GRACE` | 2.5 s | How long countable fruit may stay above the rot line (exactly 300 fixed steps) |
| `MAX_FRAME_DT` / `MAX_FRAME_STEPS` | 0.1 s / 12 | Realtime frame catch-up cap (the browser loop passes raw rAF delta and lets the engine clamp) |
| `DANGER_VISIBLE_AFTER` (UI) | 0.1 s | Presentation debounce for the danger pill / red pulse; the engine timer starts immediately |

Each fruit has an id, tier, nominal radius, position, velocity, rotation angle/spin (angle rotates the collision silhouette), mass `r²` (`BOSS_MASS_SCALE × r²` for fuse fruit), an `age`, and two gameplay flags: `countable` and `touched` (`touched` means it has contacted a countable fruit).

## Tilt and gravity

The engine stores the player's tilt input as `state.tiltX` and `state.tiltY`, each clamped to `[-1, 1]` by `engine.setTilt(state, x, y)` (non-finite values become 0). `(0, 0)` is neutral straight-down gravity.

`engine.gravityDir(tiltX, tiltY)` maps the input to a unit gravity direction:

```text
roll = tiltX * TILT_ROLL                     // ±60°
gx   = sin(roll)
gy   = cos(roll) * (1 + tiltY * TILT_PITCH_GAIN)
```

The vector `(gx, gy)` is normalized and multiplied by `GRAVITY`. The mapping is continuous everywhere:

- `tiltX > 0` rolls gravity toward the right wall; `tiltX < 0` toward the left wall.
- `tiltY > 0` makes gravity steeper down; `tiltY = 0` is neutral; `tiltY < 0` lifts gravity toward the ceiling (`(0, -1)` at full `tiltY = -1` with `tiltX = 0`).
- Combined roll and lift reaches every direction around the circle (at full `tiltX = 1` with `tiltY = -1`, gravity points right and slightly up; with `tiltY = -2/3` it points horizontally right).

Client input mapping:

- **Device orientation (phone):** `deviceorientation` events are enabled from the Play/Resume user gesture. If the browser exposes `DeviceOrientationEvent.requestPermission()` (iOS), Play waits for that prompt to settle (with a 4 s safety timeout) before starting batch 1 and its countdown; a `granted` result attaches the `deviceorientation` listener, while `denied`/other results leave drag/keys working. The first valid event after Play (or after Resume, Recenter, or a new game) sets the neutral baseline `(baseGamma, baseBeta)`. Then `tiltX = clamp((gamma - baseGamma) / 28°, -1, 1)` and `tiltY = clamp((beta - baseBeta) / 28°, -1, 1)`. If no valid event arrives for 900 ms after the listener is live, sensor input expires and the target returns to neutral. If permission is denied or no valid event arrives within 1.5 s of play starting, the touch hint switches to “Drag to tilt the crate” (drag and keys stay active). If live sensor events arrive later, they take over again. Sensor input clears a debug-pinned tilt.
- **Recenter:** the Menu card has a **Recenter tilt** button, and `R` recenters during play. Both zero the drag/key/tilt target and engine tilt, clear the neutral sensor baseline, announce “Tilt recentered. Hold your phone comfortably.” via the live region, and let the next sensor reading establish a new hold at the current pose. Resume also re-zeroes the sensor hold.
- **Drag (touch/mouse):** press anywhere on the playfield except the bottom 40 CSS px paper margin (plus any extra letterbox band below the fitted world); dragging right/left sets `tiltX = clamp(dx / 66 px, -1, 1)`, dragging up/down sets `tiltY = clamp(dy / 66 px, -1, 1)` (drag up → negative `tiltY` → gravity lifts toward the ceiling). Releasing, `pointercancel` or window blur cancels the drag: the target returns to live sensor tilt if one is active, otherwise to neutral. Only one active drag owns the tilt; another pointer pressed during a drag is ignored. A thumb resting in the bottom margin never claims ownership, so a second (non-primary) finger on the playfield can still start tilting.
- **Keyboard:** `←`/`→` or `A`/`D` roll left/right; `↑`/`↓` or `W`/`S` lift/steepen (`↑` = negative `tiltY`); held key combinations combine and are normalized to magnitude 1 (e.g. Right+Down → `(0.707, 0.707)`). Key ids are lowercased so Shift/Caps changes cannot stick a key. OS auto-repeat keeps held keys active and never cancels another held key or an active drag; pressing a new direction key cancels an active drag. `R` recenters tilt during play.
- Main smooths the applied tilt toward the active target at `TILT_SMOOTH_RATE` 16/s (exponential response) and calls `engine.setTilt` each frame before advancing physics. Priority: active drag, then held tilt keys, then live sensor, then a debug-pinned tilt, then neutral. Starting a new game, starting play and resuming always zero the engine tilt input first.

## Batches

- `createGame` starts in `ready` with `batches = 0`, an empty crate and no queued fruit.
- `start(state)` transitions to `playing` and, if no batch exists yet, schedules batch 1.
- **Scheduling a batch** (`scheduleBatch`, exported as `forceNextBatch(state)` for debug/tests while playing and no boss wave is active):
  1. Increment `state.batches`.
  2. `interval = max(BATCH_MIN_INTERVAL, BATCH_BASE_INTERVAL - (batches - 1) * BATCH_INTERVAL_DECAY)`.
  3. Set `batchInterval = interval` and `nextBatchTimer = interval`.
  4. Reset `spawnQueue = []`, `spawnTimer = 0`.
  5. If `batches % BOSS_EVERY_BATCHES === 0`, schedule a **boss wave** (see below) and return `{index, count: bossCount, interval, boss: true, bossRound}`.
  6. Otherwise `count = min(BATCH_MAX_SIZE, BATCH_BASE_SIZE + floor((batches - 1) / BATCH_SIZE_STEP_EVERY))` and draw `count` spawn specs from the seeded RNG in order: tier (weighted pick among tiers 0–4), `x` uniformly inside the tier's angle-0 silhouette side bounds minus `SPAWN_SIDE_PAD`, `vy` in `[SPAWN_VY_MIN, SPAWN_VY_MAX]`, `vx` in `[-SPAWN_VX_JITTER, SPAWN_VX_JITTER]`, and `spin` in `[-SPAWN_SPIN_JITTER, SPAWN_SPIN_JITTER]`; return `{index, count, interval, boss: false, bossRound}`.
- **During `step`:** while `state.bossActive` is false, `nextBatchTimer -= dt`; if it reaches `<= 0`, the next batch is scheduled and a `{type:'batch', index, count, interval, boss, bossRound}` event is emitted. While a boss wave is active the next-batch countdown is paused. When `spawnQueue` is non-empty, `spawnTimer -= dt` first; if it is now `<= 0`, the first queued spec becomes a body. Normal specs spawn at `y = TOP_Y + SPAWN_TOP_PAD - tierExtent(angle 0).minY` (silhouette top just under the lid) with `countable = false`, `touched = false`, `age = 0`, and update `state.maxTier` if the spawned tier is the highest seen. A `{type:'spawn', bodyId, tier, x, y, r, batch, boss}` event is emitted and `spawnTimer += SPAWN_STAGGER` (carrying the remainder, so gaps alternate 10 and 11 fixed steps and average 0.085 s).
- **Early batch dump:** the HUD **Next batch** card is a button, and `Space`/`Enter` (when focus is not on a button) call `engine.requestEarlyDump(state)`. It succeeds only while `status === 'playing'`, no boss wave is active, and `spawnQueue` is empty; it sets `nextBatchTimer = 0` so the next fixed step schedules the next batch through the normal path (including starting a boss wave if the next batch is a multiple of 5). Otherwise it returns `{type:'reject', reason}` (`not-playing`, `boss`, or `spawning`) and the next batch is untouched.
- **Boss waves (fuse fruit):** on every fifth batch (`BOSS_EVERY_BATCHES`), `bossRound++`, `bossActive = true`, `bossTotal = bossRemaining = min(BOSS_MAX_COUNT, BOSS_BASE_COUNT + (bossRound - 1) * BOSS_COUNT_STEP)` (2, 4, 6, 8, 10, 12, 12…), and `bossTimeLimit = bossTimer = bossTimeForCount(bossTotal) = min(BOSS_MAX_TIME, BOSS_TIME_LIMIT + max(0, bossTotal - BOSS_BASE_COUNT) * BOSS_TIME_PER_FRUIT)` (2 → 20 s, 4 → 23 s, 6 → 26 s, 8 → 29 s, 10 → 32 s, 12+ → 35 s). Spawn specs are deterministic (no RNG draws): `count` fuse fruit placed evenly around an ellipse of horizontal radius `(RIGHT - LEFT)/2 - r - BOSS_RING_PAD` and vertical radius `BOSS_RING_RY = 150`, centered at `x = W/2`, `y = RIM_Y + BOSS_RING_PAD + r + BOSS_RING_RY` with `r = tiers.LIST[BOSS_TIER].r = 32`. Every spec has `boss: true`, `tier = BOSS_TIER`, `vx = vy = spin = 0`, and an explicit `y`; all spawn positions and their radius-32 silhouettes fit inside the safe crate area below the rot line (`top edge ≥ RIM_Y + 6`) and are spaced far apart (ring spacing stays > 2r up to the 12-fruit cap). They spawn one by one through `spawnQueue` at their ring positions, are immediately `countable` (they pop into the safe area rather than falling in as incoming), and do not update `maxTier` or appear in the ladder/result biggest-fruit preview. Fuse fruit use a custom fuse-berry drawing and the tier-3 circular collision silhouette (`r = 32`), with mass multiplied by `BOSS_MASS_SCALE` (20) so they feel heavy and push ordinary fruit aside.
- Countdowns and spawns only advance while `status === 'playing'`. Pausing freezes the countdown, queued spawns, physics and timers. `start()` does not emit a `batch` event for batch 1; later batches do.

## Physics

- Fixed step 1/120 s. The browser loop passes the raw frame delta to `advance`, which clamps it to `MAX_FRAME_DT` (0.1 s) and runs at most 12 fixed steps per frame. Resuming from pause clears the accumulator.
- Each step first handles batch timer and spawn queue, then integrates every body with gravity `GRAVITY * gravityDir(tiltX, tiltY)`, air drag 0.12/s, spin decay 6/s and angle wrap to `(-π, π]`.
- Contacts are solved with **24 sequential-impulse iterations**: all four wall/floor/ceiling boundaries, then every pair of bodies in id order.
- Fruit contacts use the collision-silhouette circles below: each overlapping circle pair applies inverse-mass-weighted positional correction (90%, 0.05 slop), normal restitution 0.08 only when approach speed exceeds 110 units/s, Coulomb friction 0.22, and a small spin nudge on the pair's first contact in iteration 0 only when tangential slip exceeds 40 units/s. The high iteration count keeps dense stacks from sinking visibly into each other.
- **Closed crate:** boundaries exist on all four sides. Side walls and ceiling use `WALL_RESTITUTION = 0.12` above `BOUNCE_THRESHOLD` (110 units/s); the floor uses `FLOOR_RESTITUTION = 0.38`. Low-speed/resting contacts do not bounce. Solver boundary checks and the final containment pass use the silhouette's rotated extents, so every subcircle stays inside `[LEFT, RIGHT] × [TOP_Y, FLOOR_Y]`. Floor contact blends spin toward `vx / r` once per step when sliding faster than `SPIN_ROLL_DEADZONE` (otherwise toward 0). Spin magnitude is hard-clamped to `MAX_SPIN = 12` rad/s.
- **Fruit-vs-fruit bounce:** for a non-merging contact whose approach speed exceeds 110 units/s, the attacking fruit's outward normal velocity is topped up after the solver, merges and merge shockwave to at least `FRUIT_RESTITUTION = 0.30` of the impact speed. The attacker is the body moving into the collision at iteration 0; same-tier contacts below Dragon fruit merge and skip this bounce; Dragon fruits never merge so fast Dragon-to-Dragon contacts bounce. Merge-consumed bodies are skipped.
- **Contacts:** a body pair is recorded once for merging purposes when any cross-circle pair is within `rSum + CONTACT_EPSILON` (0.02). `touched` is set only on a body that contacts an already-countable body (`if (a.countable) b.touched = true; if (b.countable) a.touched = true;`).

### Collision silhouettes (`tiers.SHAPES`)

Each tier collides with the union of one to nine circles, defined in world units and rotated by the body's `angle` (offset `(x, y)` plus circle radius). Stems, leaves, the strawberry cap, the pineapple crown and dragon-fruit scales are decorative and do not collide. The E2E silhouette audit checks both bounding extents and rasterized body coverage (art outside collision ≤10%, collision outside art ≤7%).

| Tier | Collision circles |
|---|---|
| Cherry, Grape, Lime, Peach, Orange, Apple | 1 circle: center `(0, 0)`, radius `r` |
| Strawberry | two shoulder circles radius `0.64r` at `(±0.30r, -0.16r)` + lower tip radius `0.48r` at `(0, +0.40r)` → half-width `0.94r`, top `-0.80r`, bottom `+0.88r` |
| Lemon | five-circle horizontal lens chain: radius `0.60r` center, `0.48r` at `(±0.40r, 0)`, `0.18r` at `(±0.70r, 0)` → half-width `0.88r`, half-height `0.60r` |
| Banana | nine-circle crescent chain: center `0.314r` at `(0, +0.385r)`; radius `0.311r` at `(±0.302r, +0.358r)`; `0.26r` at `(±0.634r, +0.214r)`; `0.197r` at `(±0.91r, -0.055r)`; `0.127r` at `(±1.083r, -0.403r)` → half-width `1.21r`, top `-0.53r`, bottom `+0.699r` |
| Pear | upper lobe radius `0.52r` at `(0, -0.40r)` + lower base radius `0.73r` at `(0, +0.24r)` → half-width `0.73r`, height `1.89r` |
| Pineapple | seven circles: center radius `0.58r` at `(0, 0)` plus radius `0.28r` at `x ∈ {-0.30r, 0, +0.30r}` on both `y = -0.54r` and `y = +0.54r` → half-width `0.58r`, half-height `0.82r`; crown is decorative |
| Watermelon | center circle radius `0.84r`, side circles radius `0.62r` at `(±0.52r, 0)`, and four diagonal fillers radius `0.30r` at `(±0.50r, ±0.47r)` → half-width `1.14r`, half-height `0.84r` |
| Dragon fruit | center circle radius `0.80r`, cap circles radius `0.62r` at `(0, ±0.30r)`, and four diagonal fillers radius `0.30r` at `(±0.40r, ±0.48r)` → half-width `0.80r`, half-height `0.92r`; scales are decorative |

Collision circles rotate with `angle`, which advances from `spin` and is wrapped to `(-π, π]` each step. Spin is therefore gameplay state for all compound tiers and is included in replay hashes. There is no torque-coupled angular solver. Every cross-circle pair of two bodies is tested and solved sequentially; single-circle tiers use a one-circle fast path. Replay fixtures are generated and verified on Node's V8; `Math.cos`/`Math.sin` may differ in the last bit across JS engines.

## Early dump

- Eligible when playing, not in a boss wave, and no batch spawns are pending (`spawnQueue.length === 0`). The HUD Next batch button gains `is-actionable`, a double-chevron `»`, amber border and `aria-disabled="false"`, and its label changes to **Dump early** (or **Start boss** when the next batch is a boss wave); its title/aria-label explains the action and the remaining auto-dump countdown.
- While batch spawns are still dropping, the label reads **Landing…** with dimmed `is-waiting` styling and `aria-disabled="true"`. Paused/other non-actionable states show **Next batch** / **Boss next**.
- Activating the card (tap/click, or `Space`/`Enter` with focus not on a button) calls `engine.requestEarlyDump`. On the next fixed step the normal timer branch schedules the next batch, emits the usual `batch` event, and spawns its first fruit immediately. Dumping through batch 5 starts the first boss wave.
- While batch spawns are still dropping, while a boss wave is active, or when not playing, the action is rejected (`reason: 'spawning' | 'boss' | 'not-playing'`); rejected taps play a deny blip, nudge the card (`is-nudge`) and write a polite hint (“Still landing — wait for this batch to finish.” / “Clear the fuse fruit before dumping.”), and the countdown continues normally. There is no cooldown or score penalty for dumping early (a deliberate design choice — dumping early is always available once settled and helps pace the player's own run).

## Boss waves

- A boss wave replaces a normal batch on every [5th batch](#batches). Its arrival emits `batch` with `boss: true, bossRound`, plays the `boss` sound and announces “Boss wave N! Pair K fuse fruit in T seconds — touch two fuse fruit together to blow them up. If any remain when time runs out, the run ends.” Normal batch countdowns pause for the duration; after the wave is cleared, `nextBatchTimer` restarts at a full `batchInterval`.
- Fuse fruit are ordinary rigid bodies for physics (collide with walls/fruit, roll, bounce, spin) and are countable for the rot line, but they never merge through the ladder. A contact pair where exactly one body is a fuse fruit is skipped by the merge loop (and never bounces as a merge candidate); fuse fruit touching a ladder fruit of the same tier index do not merge.
- When two fuse fruit touch (any cross-circle contact recorded in solver iteration 0), both are consumed and **annihilate** instead of merging: no larger fruit is spawned, `merges` is not incremented, `maxTier` is unchanged, `bossRemaining` decreases by 2, score increases by `BOSS_PAIR_POINTS` (25), and an `{type:'annihilate', x, y, bodyIds, r, gained, score, remaining, round}` event is emitted. A fuse fruit can take part in at most one annihilation per fixed step (same shared consumed-id set as merges); four fuse fruit touching can annihilate as two pairs in one step, while three touching leave one.
- When the last pair annihilates (`bossRemaining === 0`), the wave is cleared: `bossActive = false`, `bossTimer = 0`, `nextBatchTimer = batchInterval`, score increases by `BOSS_CLEAR_BONUS` (50), and a `{type:'boss-clear', x, y, r, round, bonus, score}` event is emitted. Clearing awards 25 per pair plus the 50 bonus (e.g., a 2-fruit wave is worth 75).
- At the end of a step while `bossActive`, after merges/annihilations and bounce, `bossTimer -= dt`. If it reaches `<= 0` with fuse fruit remaining, the wave fails: `bossTimer = 0`, `status = 'over'`, `overReason = 'boss'`, `overTime = state.time`, accumulator clears, and one `{type:'gameover', reason:'boss', score, time}` event is emitted (the rot-line check is skipped on that step). A pair annihilating on the same step the timer would expire still clears the wave first because annihilation runs before the timer check.
- The results card shows the eyebrow **“Boss wave failed!”** for a boss timeout instead of “Bin's full!”, `#over-summary`/`#live` are prefixed “Boss wave failed. ”, and the results line reads `Batches reached N · lasted m:ss`. Normal rot-line game overs set `overReason = 'overfill'` and keep the “Bin's full!” eyebrow — including when the bin fills during an active boss wave (the HUD/results branch on `overReason === 'boss'`, never on `bossActive`). The over card is described by both its eyebrow and summary (`aria-describedby="over-eyebrow over-summary"`).
- Boss UI: while active, the top stage stack shows a boss pill (“Boss wave! K left · 18.2s” with a draining bar) above the danger pill if both are visible, plus a second-line hint “Touch two fuse fruit together to blow them up!” The HUD Next batch button switches to `Boss` / countdown / `K left` amber badge in an amber `.is-boss` style. When the next normal batch will be a boss wave, the HUD label reads **Boss next** (or **Start boss** when early-dump action is available). Boss announcements use the existing polite `#live` region, including **10 seconds left** and **5 seconds left** warnings; danger keeps the assertive `#alert`.
- `state.bossRound`, `bossActive`, `bossTotal`, `bossRemaining`, `bossTimer`, `bossTimeLimit`, `overReason`, each body's `boss` flag, and boss spawn specs (`y`, `boss`) are part of the deterministic state and replay hash. `checkStateSanity` validates them (boss bodies must use `BOSS_TIER`, be contained in the crate and are exempt from `maxTier`; boss fruit mass is `BOSS_MASS_SCALE × r²` (20 × 1024), asserted by unit tests; `bossTimeLimit` must equal `bossTimeForCount(bossTotal)` and `bossTotal` must equal `bossCountFor(bossRound)` once a round exists; `bossActive` must agree with `bossRemaining > 0`; boss spawn specs must use a boolean `boss` flag, zero velocity/spin and lie inside the crate). `addBossFruit` is a debug/test helper: inserting fuse bodies does **not** change `bossTotal`/`bossRemaining`. However, while a wave is active, any fuse-fruit pair that annihilates (including debug-added bodies) decrements `bossRemaining` by 2, so added pairs can clear an active wave and earn the clear bonus (tests use this to build controlled pairs); with no active wave, a pair annihilates for +25 only.

## Game states

- `ready` — start card shown; no simulation runs; `forceNextBatch` returns null and `step` does nothing.
- `playing` — fixed-step simulation, tilt input, HUD countdown, batches and danger timer active.
- `paused` — simulation and effects freeze; the Menu dialog is shown. Resuming clears any leftover frame accumulator and re-zeroes the sensor hold.
- `over` — simulation stops; the board remains visible behind the results card; `step`/`run` ignore calls and `forceNextBatch` returns null.

`createGame` begins in `ready`; `start()` transitions to `playing`. `pause()` and `resume()` only act on their matching states and reset nothing except accumulator handling on resume. A fresh run always creates a brand-new state. `run(state, seconds)` only resets the accumulator when the state is `playing`; paused/ready/over states are left byte-identical.

## Merging

Contact pairs are recorded during solver iteration 0 when any cross-circle pair of the two silhouettes is within `rSum + 0.02` units, and processed after all contact iterations, sorted by body id pairs.

For each pair `(A, B)` in order:

1. Skip if either body was already consumed this step.
2. Skip unless `A.tier === B.tier` and `tier < 12`.
3. Spawn one new body of `tier + 1` at the midpoint of A and B, clamped inside all four crate boundaries using the new tier's rotated collision extents.
4. New velocity is the mass-weighted average of A and B, with a pop subtracted from `vy` (upward on screen): `MERGE_POP * (0.75 + newRadius / 180)`, roughly 190–331 u/s depending on tier. New angle is the wrapped circular mean `atan2(sin a + sin b, cos a + cos b)` (opposite angles fall back to `a + π/2`); spin is 40% of the combined spin, clamped to `±MAX_SPIN`; `age = max(A.age, B.age)` so an incoming merge does not restart the 1 s fallback window.
5. **Bosses skip merging:** if either body is a fuse fruit the pair is handled by the annihilation rules above instead of ladder merging; only non-boss equal tiers merge.
6. **Merge shockwave:** pre-step surviving bodies within `newReach + otherReach + MERGE_BLAST_REACH + 0.85 * newReach` of the merge center get an outward velocity impulse along the center-to-body direction, scaled by `MERGE_BLAST_IMPULSE * (0.55 + 0.065 * min(newTier, 10)) * (1 - dist / reach)`, where reaches use silhouette bounding radius. A and B are consumed before this pass; bodies are visited in id order; same-step newborn fruit is never hit by a same-step shockwave.
7. Mark A and B consumed. Later pairs referencing them are skipped.
8. Add `pointsFor(tier + 1)` to score, increment merge count, update largest tier.
9. **Countability of the newborn:** `countable = A.countable || B.countable`. Merging two countable fruit counts immediately; merging two incoming fruit overhead keeps the newborn incoming (with the older parent age) until it enters the crate, touches a countable fruit, or hits the 1 s fallback.

Consequences:

- **One pair per fruit per step.** Three equal fruit touching in a row merge one pair; the third remains. A merged fruit never merges again in the same fixed step; cascades happen on following steps.
- **Dragon fruits do not merge.** They still act as normal colliding bodies. Watermelons do merge into Dragon fruit.
- **Only actual contact counts.** Equal fruit separated by empty space never merge until they touch.
- The merge event emitted to the UI contains: `type: 'merge'`, `x`, `y`, `tier` (new tier), `fromTier`, `gained`, `score`, `bodyId`, and `mergedIds: [idA, idB]`. The UI plays a brief scale pop on the new fruit plus particles, ring and screen shake; under reduced motion, particles, shake and the scale pop are suppressed while rings and score popups remain.

## Incoming exemption and the rot line (bin-full rule)

Each body has a boolean `countable`. Ordinary `addFruit` bodies default to `true` unless `options.countable === false`. Normal batch-spawned fruit start with `countable = false` (“incoming”); boss fuse fruit spawn with `countable = true` inside the safe area.

A thrown fruit becomes countable on the first fixed step where any of these is true:

- its top edge (topmost point of its collision silhouette) is at or below the rim: `y + ext.minY >= RIM_Y`, or
- it has touched an already-countable fruit (`touched` is set on the incoming body in a contact where the other body is countable), or
- its age reaches `ENTER_FALLBACK` (1.0 s).

Newly thrown fruit bumping each other overhead do **not** end each other's exemption: two incoming fruit can touch or merge above the rim without starting the rot timer (a merge of two incoming fruit stays incoming). A merge involving a countable fruit is countable immediately, so merging above the rim never pauses an active timer. The 1 s fallback is a backstop for fruit held near the ceiling by upward tilt or artificially placed bodies.

Boss timer expiry (see Boss waves) is checked before the rot-line check; if it triggers, the run ends immediately with `overReason = 'boss'`. Otherwise, after each step's merges/annihilations are applied, the game checks for **overfull** bodies: `countable === true` and `y + ext.minY < RIM_Y` (topmost silhouette point above the rot line). For a single-circle tier `ext.minY = -r`; compound and rotated silhouettes use their actual current extents.

- If at least one body is overfull, `overfillTimer += FIXED_DT`.
- If none is overfull, `overfillTimer = 0`.
- When `overfillTimer + 1e-9 >= 2.5`, it is pinned to 2.5, status becomes `over`, `overReason = 'overfill'`, `overTime` records the game time, the accumulator clears, and exactly one `gameover` event is emitted: `{ type: 'gameover', reason: 'overfill', score, time }`. The epsilon makes the grace period exactly 300 steps (2.5 s), so `run(state, 2.5)` from the first overfull step ends the game.
- While `status === 'over'`, `step` and `run` do nothing and return no events.

Notes and edge cases:

- The timer is shared across all overhanging fruit. There is no per-fruit calculation.
- A fruit that enters the crate and later gets pushed above the line by a batch or tilt is countable and starts the timer.
- Tilted-up gravity holds fruit against the ceiling in the danger headroom; after the 1 s fallback those fruit become countable and start the rot timer, so holding the phone upside-down forever ends the run.
- **Presentation debounce:** the engine timer starts on the first overfull step, but the UI only shows the “CLEAR THE LINE!” pill, pulsing red line and red wash once `overfillTimer >= 0.1` s. The playfield has no permanent rot line; the pulsing dashed line appears only while the warning is live (and the menu legend shows a diagram of the line).
- A merge that removes the only overhanging bodies resets the timer on that same step unless the new larger fruit's top is still above the line.
- The timer and batch countdown only advance while playing. Pausing freezes both.
- Restarting creates a new state, dropping all bodies, score, batches, timer and accumulator. Best score persists separately in the UI layer.

## Score and best score

- `score` starts at 0. Ladder merges add `t*(t+1)/2`; each fuse-fruit annihilation pair adds `BOSS_PAIR_POINTS` (25) and clearing a boss wave adds `BOSS_CLEAR_BONUS` (50).
- The UI treats best as `max(best, score)` as soon as the score rises, and writes `fruitjumble.best.v1` to `localStorage` on change. If the new key is absent, boot reads the pre-rename `shakeit.best.v1` (and `shakeit.muted.v1` for mute) as a one-time fallback; new writes only go to the Fruit Jumble keys. Storage access is wrapped; if it throws, the best still works for the current page session.
- `newBest` on the results card means `score > best at the start of this run` and `score > 0`.
- The results card shows score, `Batches reached N · lasted m:ss`, best and biggest fruit; the eyebrow reads “Bin's full!” for a rot-line loss or “Boss wave failed!” for a boss timeout. Score is an integer displayed in the HUD and results card. Biggest fruit only tracks ladder tiers, not fuse fruit.

## Controls and accessibility

| Action | Touch / mouse | Keyboard |
|---|---|---|
| Tilt | Tip the phone (device orientation; neutral hold calibrated on Play/Resume/Recenter) or press and drag on the playfield (66 px = full tilt; release returns to live sensor tilt or neutral) | `←`/`→` or `A`/`D` roll; `↑`/`↓` or `W`/`S` lift/steepen (combinations normalized) |
| Early dump | Tap the HUD **Next batch** card (when no batch is still dropping and no boss wave is active) | `Space` or `Enter` (focus not on a button) |
| Recenter tilt | Menu card → **Recenter tilt** button | `R` during play |
| Pause / menu / resume | Menu button in the HUD stats row opens the menu and pauses; Resume in the menu resumes | `P` or `Escape` opens the menu; `Escape` or `P` resumes from it |
| Mute | Sound toggle inside the menu, start card, or game-over card | `M` anywhere (also announced via the live region) |
| Move through dialogs | Tap | `Tab` / `Shift+Tab` cycles the current card's buttons (Start: Play ↔ Sound; Menu: Resume → Start over → Recenter tilt → Sound; Over: Play again ↔ Sound) |
| Start over | In the menu, tap twice (first tap arms/re-labels, second confirms within 3 s) | Focus Start over and press `Enter`/`Space` twice |
| Debug panel (only `?debug=1`) | Panel buttons | `` ` `` toggles the panel; panel is created by `debug.js` only in debug mode |

- The header has no brand row: the compact HUD holds only Score, Best, the Next batch button (label + countdown + a `#N` batch badge; `—` / `#–` while ready, `Landing…` while a batch is still spawning, `Dump early` / `Start boss` with a `»` chevron and amber border when actionable, frozen countdown while paused, `0.0s` when over; while a boss wave runs it shows `Boss`, the boss timer and `K left` remaining in an amber style; when the next batch is a boss wave it reads `Boss next`/`Start boss`) and Menu on one row. The next-batch button is ≥44 px tall, carries `aria-disabled` and a descriptive `aria-label`/`title`. Top stage pills (boss with hint, and danger) share a centered vertical stack. The menu card shows a **Rot line** legend diagram and a **Fuse fruit** legend (with a mini fuse-fruit canvas) plus Resume, Start over, Recenter tilt and the Sound toggle; the start and game-over cards each carry a compact corner Sound toggle. The start lede explains early dump and fuse fruit; the results line reads `Batches reached N · lasted m:ss`.
- Pointer presses in the bottom paper margin beyond the fitted world (at least 40 CSS px plus letterboxing) never start a drag, so a thumb can rest there. Active drags that move into the margin keep tilting and release normally. `pointercancel` and window blur cancel an active drag.
- Buttons have at least 44×44 CSS px touch targets (menu button and corner Sound buttons draw 36 px chrome with a 44 px expanded hit area; menu and primary buttons are 48–52 px tall) and visible focus styles. Primary CTA text uses the dark red gradient with `#fffaf0` text; accent, note and emphasis colors meet AA contrast.
- Primary buttons, overlays and focus order are real DOM elements; the playfield is a focusable canvas with an accessible label. While an overlay is open, the HUD and canvas are `inert`, the dialog has `aria-modal="true"`, and the game-over card exposes an `aria-describedby` score/best/batches/time/biggest-fruit summary plus a polite live announcement. Each card owns its buttons. Visible button/canvas focus rings are gated behind keyboard modality (`.kbd`) so touch first paint and pointer play do not show an off-brand focus ring; the first keyboard event reveals it. Merges in the same step are coalesced into one polite live message, and danger onset is announced through a dedicated always-present assertive `role="alert"` region (“Clear the line! Fruit is above the rot line.”) rather than relying on unhiding the visual pill.
- Keyboard auto-repeat only re-asserts held tilt keys; it is ignored for pause/mute/other actions and dialog traversal (`Tab` while a dialog is open always runs the trap).
- The shared Sound controls use a constant `aria-label="Mute sound"` with `aria-pressed` true when muted, swap their on/off icons, announce Sound on/off via the polite live region, and the menu control updates its visible “Sound on”/“Sound off” label. Toggling Sound keeps focus on the button; Resume closes the menu and returns focus to the canvas.
- Canvas drawing respects `prefers-reduced-motion` for shake/particle suppression, danger washes and animated danger dashes; all timers and numbers remain readable.
- The hint reads “Tip your phone to tumble · drag also tilts” when motion is available/awaiting and switches to “Drag to tilt the crate” when permission is denied or no sensor events arrive; on desktop pointer-fine devices it shows “Drag or arrow keys to tilt”. It shows while playing, not in danger and before 6 s, and is dismissed by any tilt input (drag, keys or meaningful sensor tilt) or opening a dialog. Start card touch note: “Tip to tumble · drag to tilt”; menu card notes: touch “Tap Next batch to dump it early”, keyboard “Space dumps · R recenters · P resumes”.
- The viewport permits pinch zoom; the canvas uses `touch-action: none` so game gestures do not scroll/zoom the page. `#app` reserves bottom/left/right safe-area insets, and the fixed header reserves the top inset. The page hides overflow and fits 320×568 through desktop widths without horizontal scrolling.
- The static paper/crate scene and per-tier fruit art are cached in offscreen canvases keyed by dimensions/scale, so large piles do not rebuild gradients and paths every frame.

## Query parameters

- `?seed=<text>` — use this seed for every new run in the page (including Play again and Start over) instead of a random/time seed.
- `?debug=1` — create the debug inspector and expose `window.__fruitJumble`. Without it, neither the DOM controls nor the hook exist.
