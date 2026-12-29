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
- **CI PR hygiene:** concurrency group is now `pages-${{ github.event_name }}-${{ github.ref }}`, and `actions/configure-pages` / `actions/upload-pages-artifact` are skipped on `pull_request` (deploy already skipped).
- **Consciously deferred minor/nit:** successful replay `--seed` summary and `--write-fixture` CLI write path remain covered only through library tests (`recordBotRun`/`makeFixture`/`verifyFixture`) to keep unit runtime down; physical-device motion-sensor/performance checks remain manual (documented in README/TESTING); E2E stays Chromium-only and is not run in CI.

### Verification after Round 2 fixes

- `npm run check:build` — PASS, `index.html` 163,886 bytes, matches a fresh build.
- `npm test` — **79/79 unit tests + 25/25 Playwright tests pass** (17 gameplay + 8 visual); all 10 screenshots regenerated after the final build and inspected (trimmed 320 start note, no focus rings, all cards fit).
- `npm run fixture` — PASS, `over`, steps 18,089, time 150.7417 s, batches 24, merges 228, score 1,790, top Apple, 250 tilt actions, `stateHash=cyrb53:1c61a0277cd113` (engine unchanged since Round 1 regeneration).
- `node tools/simulate.mjs --games 25 --seed review` — **25/25 finished, 0 failures**, time median 159.5 s (132.5–222.2), score median 2,037 (1,391–3,784), batches median 26 (20–40), merges median 254 (168–455), top tiers Apple 13 / Pear 11 / Pineapple 1 (engine unchanged since this run).

### Final status

All blockers and majors from both rounds are fixed and verified; the only remaining items are explicitly deferred manual-device checks and minor test/runtime-cost trade-offs documented above and in README/TESTING.
