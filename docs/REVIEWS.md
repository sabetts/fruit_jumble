# Independent review log

Subagent reviews are part of the workflow (see `AGENTS.md` § Review loop). Reviewers are read-only: they report ranked findings with file references and do not edit files. This log records each round, what was fixed, and what remains.

## Round 1 — initial Fruit Jumble build

Three independent read-only reviewers checked the initial playable build (`fe74165`): rules/physics/game feel, mobile UX/accessibility/visual, and build/tooling/tests/docs. **0 blockers, 7 majors** (one overlapping input bug counted by two reviewers), plus 26 minor/nit items. All blockers and majors and every cheap minor were fixed; the initial fixes were committed and reviewers re-briefed for Round 2.

| Reviewer | Focus | Result |
|---|---|---|
| Rules / physics / game feel | determinism, tilt mapping, closed-crate solver, batches, incoming exemption, rot timer, bot/simulator, test gaps | **0 blockers, 2 majors** (keyboard diagonal/repeat cancellation; batch-spawned fruit never updated `maxTier`), 5 minor (spawn cadence 0.1 s instead of 0.085 s; `run()` mutated paused/ready/over accumulator; debug tilt lifecycle stale/mutable outside playing; incoming merge reset fallback age; sanity/test gaps) |
| Mobile UX / accessibility / visual | screenshots, copy, tilt/sensor flow, touch/focus/keyboard, HUD/readability, reduced motion | **0 blockers, 4 majors** (keyboard diagonal/repeat; margin thumb blocked second-finger drag via `isPrimary`; sensor recenter/fallback undiscoverable + permission prompt started batch 1; stale desktop screenshots), 7 minor (drag release vs sensor precedence docs; per-frame DOM/canvas work; off-brand focus ring on touch first paint; start-card line/badge/desktop copy gaps; live-region/ARIA naming issues; tiny micro-labels/6-digit score clipping; stale cooldown comment) |
| Build / tooling / tests / docs | artifact self-containment, build validation, debug gating, tests, docs | **0 blockers, 1 major** (CI ran `npm run build` before unit tests, hiding a stale committed `index.html`), 8 minor/docs gaps (placeholder review log; build validator bypass via `>` inside quoted attribute; bot top-tier wording mismatch; AGENTS hint/repeat-Tab inaccuracies; RULES typo/source list; debug API doc nuances; dead `--bot-seed`; coverage gaps) |

### Resolutions

**Input and client**

- **Keyboard diagonal + repeat (major):** `onKeyDown` tilt branch no longer wipes the held-key set; it cancels only an active drag on a non-repeat keydown, canonicalizes key ids to lowercase (`normalizeKey`) so Shift/Caps changes cannot stick keys, and combines held keys normalized to magnitude 1. E2E holds Right+Down (asserts ~0.707/0.707), dispatches a repeat ArrowRight and asserts both stay active, releases Down and asserts Right remains, then releases Right to neutral.
- **Bottom-margin thumb vs second finger (major):** removed the `event.isPrimary === false` rejection in `onPointerDown`; the existing `dragging` guard still gives one active drag exclusive ownership. E2E dispatches a primary touch in the margin followed by a non-primary finger dragging on the playfield and asserts tilt works, plus the original active-drag hijack guard.
- **Sensor permission, recenter, fallback and stale expiry (major):**
  - `beginPlay` now awaits `DeviceOrientationEvent.requestPermission()` (promise, 4 s safety timeout) before starting batch 1/countdown; `granted` attaches the listener, anything else sets `sensorState='denied'` and starts immediately with drag/keys.
  - Added `sensorState` lifecycle (`idle|pending|awaiting|active|denied|unavailable`), 900 ms stale-event expiry (`SENSOR_STALE_MS`), and 1.5 s awaiting-without-event hint fallback (`#hint-touch` switches to “Drag to tilt the crate”; later live events restore the tip hint).
  - Added **Recenter tilt** button to the menu card and `R` during play; both zero engine/current/drag/key targets, clear the sensor baseline and debug pin, announce “Tilt recentered. Hold your phone comfortably.” on `#live`, and establish a new hold from the next event. Resume also re-zeroes the hold.
  - E2E covers granted calibration/tip-right/tip-up, `R` recenter and re-baseline, 900 ms sensor expiry returning to neutral, and denied permission showing the drag hint while drag tilt still works.
- **Drag release vs sensor precedence docs (minor):** documented that release returns to live sensor tilt if active, otherwise neutral (README/RULES/AGENTS).
- **Per-frame work (minor):** `updateHud`/`updateDanger` only write attributes/styles when values change; `tick` skips canvas rendering while `ready`/`paused` unless `renderDirty` (set on new game, overlay changes, resize, recenter, debug mutations/freeze; over-state FX keep rendering); renderer reuses a scratch body-sort array.
- **Focus ring (minor):** button/canvas `:focus-visible` rings are scoped under `.kbd`, so touch first paint and pointer play show no blue ring while the first keyboard event reveals it. Fresh phone/small/desktop screenshots confirm.
- **Start card comprehension (minor):** lede now says “Tilt the crate — tip your phone or drag” and names the rot line; HUD badge renders `#N` (dash while ready), giving it visible meaning; ready HUD shows `—` / `#–`; paused keeps the frozen countdown; results line pluralizes `1 batch` / `N batches`.
- **ARIA / live regions (minor):** added always-present assertive `#alert` (`role="alert"`) announcing danger onset (“Clear the line! Fruit is above the rot line.”) and clearing it when safe; visual pill is `aria-hidden="true"`; `#next-card` is `role="group"`; same-step merges/batches are coalesced into one polite `#live` message.
- **Small type/HUD edge (minor):** micro-labels raised to 0.62–0.65rem, legend cue to 8 px, score font min 0.98rem with tighter tracking, badge `#N` sizing; 320 px E2E measures labels, badge, countdown and a 6-digit score fit plus ≥4 px start eyebrow-to-Sound gap. Updated stale CSS comment.
- **Screenshots (major):** all screenshots regenerated after final build/CSS and manually reviewed (`phone-start/play/menu/over/danger`, `small-start/menu/play`, `desktop-start/play`).

**Engine, rules and tools**

- **`maxTier` on spawn (major):** batch spawning updates `state.maxTier`; unit test covers a spawned Lemon and `checkStateSanity` now flags `body.tier > maxTier`.
- **Spawn cadence (minor):** `step` decrements `spawnTimer -= dt` before testing and adds `SPAWN_STAGGER` with carry remainder, so gaps alternate 10/11 fixed steps averaging 0.085 s (8-fruit batch ~0.6 s). Unit test checks [1,11,21] and 10/11-step gaps. Fixture regenerated (intentional timing change).
- **Paused `run()` immutability (minor):** `run()` clears accumulator only when `playing`; lifecycle test asserts paused state (with nonzero accumulator) is byte-identical after `step`/`advance`/`run`.
- **Debug tilt lifecycle (minor):** `resetTiltInput()` zeroes engine tilt on new game/begin play; live sensor events clear the debug pin; docs describe the lock lifecycle.
- **Incoming merge age (minor):** merged bodies take `age = max(a.age, b.age)`; tests cover incoming+incoming merge staying incoming without resetting age, and countable+incoming merge becoming countable immediately with the older age.
- **Debug API docs (minor):** documented `dangerDemo` playing-only/reset caveats (`maxTier` raised, batches/time/tilt kept), `clearSpawns` resetting `spawnTimer`, `freeze(true)` now also freezing over-state FX in code, live sensor clearing `setTilt` pin, and `step()` advancing real engine batch timers/spawns.
- **Sanity/tests (minor):** `checkStateSanity` now checks body id uniqueness/positivity, tier validity, age, `maxTier >= body.tier`, `overTime`, and spawn-spec x/vx/vy/spin bounds; unit tests added for those, rotated compound silhouettes in every corner, ceiling merge clamp, maxTier/age, paused accumulator, and diagonal/repeat/sensor-fallback E2E paths.
- **Dead `--bot-seed` (minor):** removed from `tools/replay.mjs` CLI/help, `replay-runner` and `createBot` (it never affected behaviour); tools test checks `--help` for simulate/replay and absence of `--bot-seed`.

**Build, CI and docs**

- **CI freshness guard (major):** `.github/workflows/pages.yml` now runs `npm run check:build` before `npm run test:unit` and `npm run build`, triggers on `pull_request`, and skips deploy on PRs.
- **Build validator quoting (minor):** template tag scanning now respects quoted attribute values (exported `extractTemplateTags`) so `>` inside quotes cannot bypass `src`/`href`/`url()` checks; CSS validator rejects `image-set()`; added negative/accept tests including `validateOutputHtml` marker/URL rejection.
- **Docs sync (minor):** corrected RULES “the third remains” typo and source list (render.js), AGENTS hint/repeat-Tab wording, bot top-tier wording across README/TESTING/AGENTS (new 25-game run: Apple 13 / Pear 11 / Pineapple 1), debug API table, simulator example output, fixture outcome/hash and test counts (79 unit, 24 E2E). Replaced placeholder review log with this record.
- **Minor deliberately deferred:** sparse real-device motion-sensor validation (physical iOS/Android permission prompt, sensor noise, landscape) remains manual, documented in README/TESTING; E2E is Chromium-only and CI does not run Playwright; the drag-to-tilt scheme has no on-screen joystick beyond the hint/menu copy.

### Verification after Round 1 fixes

- `npm run check:build` — PASS (`index.html` 162,438 bytes, fresh after final source edit).
- `npm test` — **79/79 unit tests + 24/24 Playwright tests pass**; screenshots regenerated and inspected.
- `npm run fixture` — PASS, `over`, steps 18,089, time 150.7417 s, batches 24, merges 228, score 1,790, top Apple, 250 tilt actions, `stateHash=cyrb53:1c61a0277cd113` (regenerated for incoming-exemption/age, spawn cadence and spawn maxTier fixes).
- `node tools/simulate.mjs --games 25 --seed review` — **25/25 finished, 0 failures**, time median 159.5 s (132.5–222.2), score median 2,037 (1,391–3,784), batches median 26 (20–40), merges median 254 (168–455), top tiers Apple 13 / Pear 11 / Pineapple 1.

## Round 2 — re-review of Round 1 fixes

The same three independent read-only reviewers re-checked commit `d2329a2` (plus the uncommitted `recenterTilt`/ticket follow-up in the working tree). Result: **0 blockers, 1 major** (the same new live-region regression found by two reviewers), 5 minor and several nits; every Round 1 finding was confirmed resolved.

| Reviewer | Focus | Result |
|---|---|---|
| Rules / physics / game feel | Round 1 fixes, determinism, solver, batches, input/tilt hints | **0 blockers, 1 major** (same-step merge/batch announcement could overwrite the game-over `#live` summary), 2 minor (recenter `sensorWaitSince`/held-input follow-up; hung permission promise left `sensorState='pending'` after timeout) |
| Mobile UX / accessibility / visual | fresh screenshots, input flow, sensor states, HUD/a11y, perf | **0 blockers, 0 majors**, 3 minor (same `#live` overwrite; recenter stale awaiting timer; hung permission hint/copy), 3 nits (over-state redraw after FX; recenter copy/no-sensor; 6-digit score 0 px slack + duplicate start note) |
| Build / tooling / tests / docs | artifact, CI, validators, tests, docs sync | **0 blockers, 0 majors**, doc/test nits (stale real-wait sentence, test numbering, README stagger/stub wording, AGENTS validator list, missing sanity-test cases, unused test var, tautological assertion) and CI PR hygiene (shared concurrency group / Pages actions on PRs) |

### Resolutions

- **Game-over `#live` overwrite (major):** `handleEvents` now tracks a `gameOver` flag and returns before writing coalesced merge/batch announcements once `endGame()` has written the complete game-over summary. Added E2E test 16: rot timer one step short + a countable matching pair above the rim merging on the fatal step; asserts `#live` is exactly `Game over. …` (not overwritten), summary matches, and the over card is visible.
- **Recenter follow-up (minor):** `recenterTilt()` now calls `clearHeldInput()` (cancels active drag and clears held keys) and resets `sensorWaitSince = performance.now()` when re-arming the sensor await, so `R`/Menu Recenter cannot spring back to held keys or immediately flip the hint to drag-only. E2E holds ArrowRight, presses `R`, waits frames and asserts tilt stays neutral and the phone hint remains; sensor test asserts the tip hint stays after recenter. Announcement copy drops “Hold your phone comfortably” when no sensor listener exists; the button stays available on all devices as a general tilt-input reset (documented, conscious choice).
- **Hung permission promise (minor):** the 4 s Play timeout now marks `sensorState='pending'` as `unavailable` before starting, so the hint falls back to drag; a late resolution can still move it to denied/awaiting/active. `beginPlay` also shows “Waiting for motion…” on a disabled Play button while the prompt is pending, uses a request token so a stale promise/new game cannot start the wrong run, and restores the label on finish/new game.
- **Over-state redraw (nit):** `tick` only renders the `over` frame while `renderDirty`, over-state FX are active (shake/particles/rings/texts/pops), or immediately after the last FX expire (one dirty frame clears them); paused/ready continue to render only when dirty.
- **Small polish (nit):** score font minimum lowered to 0.94rem for 320 px 6-digit slack; start-card touch note trimmed to “Tip to tumble · drag to tilt” (the lede already explains phone/drag); README stagger spans corrected (~0.6 s for batch 1, ~0.6–1.1 s for 8–14 fruit) and granted/denied stubs wording aligned; TESTING real-wait sentence and gameplay test numbering (14–16) fixed; AGENTS validator notes now mention `image-set()` and the quoted-attribute tag scanner; replay sanity tests now cover zero body id, invalid tier, negative age and out-of-range spawn `vx`; unused engine-test variable and tautological assertion removed.
- **CI PR hygiene:** concurrency group is now `${{ github.event_name == 'pull_request' && format('pages-pr-{0}', github.ref) || 'pages' }}` (PR test runs get `pages-pr-<ref>`, deploy runs share `pages`), and `actions/configure-pages` / `actions/upload-pages-artifact` are skipped on `pull_request` (deploy already skipped).
- **Consciously deferred minor/nit:** successful replay `--seed` summary and `--write-fixture` CLI write path remain covered only through library tests (`recordBotRun`/`makeFixture`/`verifyFixture`) to keep unit runtime down; physical-device motion-sensor/performance checks remain manual (documented in README/TESTING); E2E stays Chromium-only and is not run in CI.

### Verification after Round 2 fixes

- `npm run check:build` — PASS, `index.html` 163,886 bytes, matches a fresh build.
- `npm test` — **79/79 unit tests + 25/25 Playwright tests pass** (17 gameplay + 8 visual); all 10 screenshots regenerated after the final build and inspected (trimmed 320 start note, no focus rings, all cards fit).
- `npm run fixture` — PASS, `over`, steps 18,089, time 150.7417 s, batches 24, merges 228, score 1,790, top Apple, 250 tilt actions, `stateHash=cyrb53:1c61a0277cd113` (engine unchanged since Round 1 regeneration).
- `node tools/simulate.mjs --games 25 --seed review` — **25/25 finished, 0 failures**, time median 159.5 s (132.5–222.2), score median 2,037 (1,391–3,784), batches median 26 (20–40), merges median 254 (168–455), top tiers Apple 13 / Pear 11 / Pineapple 1 (engine unchanged since this run).

### Final status

All blockers and majors from both rounds are fixed and verified; the only remaining items are explicitly deferred manual-device checks and minor test/runtime-cost trade-offs documented above and in README/TESTING.


## Round 3 — review of early dump, boss fuse waves and Fruit Jumble rebrand

Three independent read-only reviewers re-checked commit `27c4bb1` (the early-dump + boss-wave feature commit `0fc7cbf` and the Fruit Jumble rebrand): UX/accessibility/visual, rules/physics/game feel, and build/tooling/tests/docs. Result: **0 blockers, 8 majors** (3 UX, 2 rules, 3 build/docs), plus 17 minor/nit items. Every blocker and major was fixed, all cheap minors were fixed, and the remaining items are explicitly deferred below.

| Reviewer | Focus | Result |
|---|---|---|
| Mobile UX / accessibility / visual | screenshots, boss-rule teaching, early-dump discoverability, assistive warnings, small-screen fit | **0 blockers, 3 majors** (boss waves never taught visually; early-dump affordance/misleading `Boss next`+`!K` states; screen-reader boss timer/rule and failure-reason gaps), 6 minor (clear announcement order/FX overlap, 320 hit-area gap, compact type, badge `K left`, results wording, 20-second copy after scaling) |
| Rules / physics / game feel | boss clearability, bot/simulator honesty, rules edge cases, coverage | **0 blockers, 2 majors** (boss waves not reliably clearable — 23/25 games ended `overReason:'boss'` with two fuse fruit wedged; simulator/fixture/docs hid `overReason` and boss-timeout failures), 6 minor (overfill-during-boss HUD mislabel; debug `addBossFruit`/`clearBodies` wave-counter ambiguity; early dump free/unlimited exploit question; coverage gaps for natural boss clear, four-boss pairs, no-RNG layout, pause freeze, same-step clear/expiry, overfill during boss, rejected dump timer; storage-key migration decision) |
| Build / tooling / tests / docs | Round 3 review log, README bot version, replay CLI problems, docs sync, tools index | **0 blockers, 3 majors** (missing Round 3 REVIEWS entry; README still referenced `tumble-v1`; `replay.mjs --seed` ignored `run.problems`), 5 minor (stale Round 2 concurrency note, docs drift, missing probe/tool index, git author still Shake It, stale hero screenshot) |

### Resolutions

**Boss clarity, early dump and assistive UX**

- **Boss waves taught visually (major):** the start-card lede now explains early dump and fuse fruit; the pause menu carries a second **Fuse fruit** legend row with a live mini fuse-fruit canvas (`renderer.drawBossPreview`); the boss pill shows a visible second-line hint “Touch two fuse fruit together to blow them up!”; the menu/legend copy matches the scaled timer instead of claiming a fixed 20 s; the start live announcement states the actual wave timer, the touch-two rule and that a timeout ends the run.
- **Early-dump discoverability and states (major):** the HUD Next-batch button now has explicit states: `Landing…` (dimmed `.is-waiting`, `aria-disabled="true"`) while a batch is still dropping; `Dump early` or `Start boss` (amber `.is-actionable`, `»` chevron, descriptive title/aria-label) once settled; `Boss`/`K left` (amber `.is-boss`) during a wave. Rejected taps play the deny blip, shake the card (`.is-nudge`) and write a polite hint (“Still landing — wait for this batch to finish.” / “Clear the fuse fruit before dumping.”). E2E covers mouse click, `Space` and `Enter`, including the `Start boss` transition.
- **Assistive boss warnings and failure reason (major):** boss start announces the scaled timer/rule/timeout; `updateBoss()` announces 10 s and 5 s milestones on `#live` (fixed milestone tracking so both thresholds fire); over card `aria-describedby` includes `over-eyebrow over-summary`; boss failure prefixes both `#over-summary` and `#live` with “Boss wave failed. ”; results line reads `Batches reached N · lasted m:ss`.
- **Overfill during a boss wave (minor):** HUD/results branches now test `overReason === 'boss'` rather than `bossActive`, so a bin-full during an active boss keeps “Bin's full!”/`Next batch`/`#N`; added engine and E2E tests (and `forceGameOver` keeps `overReason='overfill'`).
- **Order, FX, compact layout and copy (minors):** event announcements are flushed in chronological order (annihilate +25 before boss-clear +50) and the `CLEAR!` popup is raised above the pair popup; the 320 px Menu button hit area keeps a ≥2 px gap from Next-batch; micro-labels raised to 0.62rem; badge shows `K left`; the 320×568 menu was compacted (eyebrow hidden on short screens, tighter legends/buttons) so both legends + four 48 px buttons fit without scrolling; results wording switched to `Batches reached`; all copy avoids a fixed “20-second” claim.

**Rules, balance, tooling honesty and coverage**

- **Boss clearability (major):** fuse fruit are now heavy (`BOSS_MASS_SCALE = 20`, mass `20 × r²`), the countdown scales with wave size (`bossTimeForCount(n) = min(35, 20 + max(0, n-2)×1.5)` → 20 s for 2 up to 35 s for 12), and the bot (`BOT_VERSION = tumble-v3`) targets boss pairs with the alignment/pin heuristic plus periodic horizontal kick bias, using only real `overfillTimer > 0` for danger override during a wave. The 25-game `--seed review` run improved from 23/25 boss-timeout endings to **25/25 finished, 0 failures, endings overfill 23 / boss 2**, median 239.8 s, score 3,939, batches 40, boss waves 8, merges 361, top tiers Pear 10 / Pineapple 8 / Apple 7. Rare boss timeouts remain a legitimate challenge; docs record the ending histogram instead of hiding it.
- **`overReason` surfaced everywhere (major):** `summarize()` includes `overReason`; fixture `expected` schema requires `overReason` (`overfill|boss`) and `replay.test.js` asserts it; simulator prints per-game `end=`, adds aggregate `endingHistogram` and human `endings` line, and JSON stays deterministic; `replay.mjs --seed` includes `run.problems`; sanity now compares `bossTimer` to `bossTimeLimit` (and validates the scaled formula), so `probe.mjs` no longer flags scaled timers. Fixture regenerated for the intentional balance/bot change: `over` (`overReason=overfill`), 232.9 s, 27,948 steps, 38 batches, 7 boss waves, 348 merges, score 3,911, Pear, 443 actions, `stateHash=cyrb53:1fea56b3d11221`.
- **Debug boss ambiguity (minor):** documented the actual semantics: `addBossFruit` inserts fuse bodies without changing `bossTotal`/`bossRemaining`, but while a wave is active any fuse-pair annihilation (including debug-added bodies) still decrements `bossRemaining` by 2 and can clear the wave/award the bonus; `clearBodies` intentionally leaves an active wave's counters/timer running for timeout/milestone tests. Added unit tests for `addBossFruit` validation, fuse mass, and physical annihilation with and without an active wave.
- **Sanity and coverage gaps (minors):** `checkStateSanity`/tests now cover non-boolean body/spawn-spec boss flags, boss body containment, boss-spec zero velocity and x/y bounds, `bossTimeLimit` formula mismatch, `bossTotal`/`bossRound` mismatch, timer range and non-boolean `bossActive`; added engine tests for per-round 2–12 scheduling/spacing/safety with no RNG draws, pause freezing the boss timer, four fuse fruit as two same-step pairs, same-step clear beating expiry vs timeout with no pair, overfill during a boss wave, early-dump rejection leaving `nextBatchTimer` untouched, and natural-physics fuse contact clearing an active wave (plus debug-added annihilation outside wave counters). E2E adds Enter/`Start boss`, overfill-during-boss labelling, and legacy storage fallback.
- **Storage migration (minor):** chosen behaviour is a one-time read fallback: when a `fruitjumble.*` key is absent, boot reads the pre-rename `shakeit.best.v1` / `shakeit.muted.v1`; all writes use the Fruit Jumble keys. E2E verifies fallback and new-key writes.
- **Early dump cost (minor, consciously accepted):** early dump stays free/unlimited once the pile is settled (no cooldown/score penalty). It is a deliberate player-pacing choice documented in RULES/TESTING rather than an exploit to patch.

**Build, tools, docs and metadata**

- **Review log and concurrency note (major/minor):** added this Round 3 section and corrected the stale Round 2 concurrency note to the actual `pages-pr-<ref>` / `pages` group expression in `.github/workflows/pages.yml`.
- **README/docs/tool sync (major/minor):** updated README, AGENTS, RULES and TESTING for `tumble-v3`, scaled boss timers, heavy fuse fruit, HUD labels/badges/results wording, `overReason` fixture schema, simulator example output/endings, and test counts. Added `tools/README.md` and `tools/probe.mjs` (single-seed timeline/probe CLI with `--verbose`/`--json`, surviving fuse-fruit positions, sanity problems) with CLI tests; documented `replay.mjs --seed` sanity failure and `--write-fixture` requiring `--seed`; refreshed the README hero screenshot for the new HUD/legend copy.
- **Git author metadata (minor):** local repo author updated from Shake It Builder to Fruit Jumble Builder before committing these fixes.

### Verification after Round 3 fixes

- `npm run check:build` — PASS, `index.html` matches a fresh build (194,969 bytes).
- `npm test` — **89/89 unit tests + 31/31 Playwright tests pass** (22 gameplay + 9 visual); all 11 screenshots regenerated after the final build and reviewed (390×844 start/play/menu/boss/over/danger, 320×568 start/menu/play, desktop start/play) plus the refreshed `docs/screenshot-play.png`.
- `npm run fixture` — PASS, `over` (`overReason=overfill`), steps 27,948, time 232.9 s, batches 38, 7 boss waves, 348 merges, score 3,911, top Pear, 443 tilt actions, `stateHash=cyrb53:1fea56b3d11221`.
- `node tools/simulate.mjs --games 25 --seed review --verbose` — **25/25 finished, 0 failures**, time median 239.8 s (139.1–355.7), score median 3,939 (1,560–6,482), batches median 40 (20–59), boss waves median 8 (4–11), merges median 361 (145–568), top tiers Pear 10 / Pineapple 8 / Apple 7, endings overfill 23 / boss 2.
- `node tools/probe.mjs --seed review-3 --verbose` — confirms the surviving fuse fruit and `overReason=boss` timeout for that seed; `--help`/bad-option smoke tests pass.

### Final read-only verification pass

After the above fixes, two independent read-only reviewers re-checked commit `8695636` and found two majors plus small polish items. All were fixed in a follow-up commit:

- **`probe.mjs` printed `bossRemaining=undefined` (major):** `summarize()` now includes `bossRemaining`; the probe JSON test runs twice byte-for-byte and asserts the summary field.
- **`addBossFruit` docs contradicted engine counters (major):** RULES/TESTING/AGENTS/REVIEWS now state that insertion does not change `bossTotal`/`bossRemaining`, but annihilation of any fuse pair during an active wave still decrements `bossRemaining` and can clear the wave/award the bonus.
- **320×568 `Dump early` truncated to `DUMP EAR…` (major):** tightened `.next-card` left padding and `.next-label` tracking under 340 px; the 320 px visual test now measures the actionable label itself (`scrollWidth <= clientWidth`) before taking `small-play.png`.
- **Polish:** pause/resume no longer re-announces boss 10 s/5 s milestones (milestone state resets only when the wave ends or the run is over); the boss HUD `aria-label` repeats the touch-two-fuse rule; HUD `aria-disabled`/`title` writes are change-guarded; boss hint base type raised to 0.68rem (0.62rem in compact short-screen layout); `.rot-mini-cue` and `.best-badge` nudged up; new games clear stale `#live`/`#alert` text; fuse mass `BOSS_MASS_SCALE × r²` asserted; spawn-spec boss flag strict-boolean and `bossTotal === bossCountFor(bossRound)` sanity checks/tests added.

### Remaining / deferred

- Physical-device motion-sensor validation, real-phone boss difficulty and performance checks remain manual (no hardware in this environment).
- E2E is Chromium-only and CI runs unit/build checks only; Playwright is run locally or in a browser-equipped job.
- Successful replay `--seed`/`--write-fixture` CLI paths are exercised by unit tests/library coverage; the CLI smoke test covers verification and invalid-write refusal.
- Boss waves are intentionally tuned so a deterministic bot clears most but not all waves (2/25 boss-timeout endings); real-player difficulty may vary with grip and batch crowding.


## Post-Round-3 tuning — rot-line grace extended to 5 seconds

User-requested rule tuning: `OVERFILL_GRACE` was extended from 2.5 s (300 fixed steps) to **5 s (600 fixed steps)**. The danger pill/line countdown now starts at 5.0 s, the menu Rot line legend and copy say 5 seconds, and all rules/tests/docs were updated. Engine/bot logic is otherwise unchanged.

- **Tests:** `npm test` — **89/89 unit tests + 31/31 Playwright tests pass**; engine grace tests are parameterised on `CONFIG.OVERFILL_GRACE`, E2E danger/overfill timers use the 5 s grace and real-wait timeouts were widened accordingly; screenshots regenerated (menu cue/legend and danger countdown reflect 5 s).
- **Fixture:** regenerated because the grace change alters overfill outcomes: `over` (`overReason=overfill`), steps 28,759, time 239.6583 s, batches 40, boss 8 waves, merges 360, score 4,089, top Pear, 38 bodies, 459 tilt actions, `stateHash=cyrb53:12c75b9ca1cbdb`.
- **Simulator (`--games 25 --seed review`, `tumble-v3`):** **25/25 finished, 0 failures**, time median 288.7 s (167.7–359.9), score median 4,628 (2,045–6,669), batches median 45 (25–60), boss waves median 9 (5–12), merges median 422 (192–583), top tiers Pear 12 / Pineapple 10 / Apple 3, endings overfill 21 / boss 4.
- **Deferred:** unchanged from earlier rounds (physical-device checks, Chromium-only E2E, manual real-phone balance).
