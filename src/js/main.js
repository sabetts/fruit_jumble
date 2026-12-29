(function (global) {
  'use strict';

  const FJ = (global.FruitJumble = global.FruitJumble || {});
  const engine = FJ.engine;
  const tiers = FJ.tiers;
  const { WORLD, CONFIG } = engine;

  const BEST_KEY = 'fruitjumble.best.v1';
  const MUTE_KEY = 'fruitjumble.muted.v1';
  // Pre-rename storage keys are read once when the new key is absent so a returning player keeps
  // their best score and mute preference. New writes only ever go to the Fruit Jumble keys.
  const LEGACY_STORAGE_KEYS = {
    [BEST_KEY]: 'shakeit.best.v1',
    [MUTE_KEY]: 'shakeit.muted.v1'
  };
  // The engine timer starts immediately, but the loud "clear the line" warning appears after a beat
  // so a one-frame bob above the rim does not flash the pill and red pulse. One shared constant
  // lives in the renderer (single source of truth for UI danger presentation).
  const DANGER_PILL_THRESHOLD = FJ.render.DANGER_VISIBLE_AFTER;
  // Dragging this many CSS pixels from the press point reaches full tilt.
  const DRAG_RANGE_PX = 66;
  // Device tilt in degrees from the neutral hold to reach full tilt.
  const SENSOR_RANGE_DEG = 28;
  // How quickly the smoothed tilt input follows the target (per second).
  const TILT_SMOOTH_RATE = 16;
  const SENSOR_STALE_MS = 900;

  const $ = (id) => document.getElementById(id);

  function clamp(value, lo, hi) {
    return value < lo ? lo : value > hi ? hi : value;
  }

  function readStorage(key) {
    try {
      const value = global.localStorage.getItem(key);
      if (value !== null) return value;
      const legacyKey = LEGACY_STORAGE_KEYS[key];
      return legacyKey ? global.localStorage.getItem(legacyKey) : null;
    } catch {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      global.localStorage.setItem(key, value);
    } catch {
      /* private mode / file URLs may block storage; the game still works */
    }
  }

  function formatClock(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function boot() {
    const params = new URLSearchParams(global.location.search || '');
    const debugMode = params.get('debug') === '1';
    const seedParam = params.has('seed') ? params.get('seed') : null;
    const reduceQuery = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

    const el = {
      app: $('app'),
      hud: $('hud'),
      stage: $('stage'),
      canvas: $('game'),
      score: $('score'),
      best: $('best'),
      nextCard: $('next-card'),
      nextLabel: $('next-label'),
      nextName: $('next-name'),
      batchNum: $('batch-num'),
      bossMini: $('boss-mini'),
      boss: $('boss'),
      bossLeft: $('boss-left'),
      bossTime: $('boss-time'),
      bossFill: $('boss-fill'),
      menuBtn: $('btn-menu'),
      soundButtons: Array.from(document.querySelectorAll('.sound-toggle')),
      overlay: $('overlay'),
      cards: { start: $('card-start'), menu: $('card-menu'), over: $('card-over') },
      playBtn: $('btn-play'),
      resumeBtn: $('btn-resume'),
      restartBtn: $('btn-restart'),
      restartLabel: $('restart-label'),
      againBtn: $('btn-again'),
      danger: $('danger'),
      dangerTime: $('danger-time'),
      dangerFill: $('danger-fill'),
      alert: $('alert'),
      hint: $('hint'),
      hintTouch: $('hint-touch'),
      recenterBtn: $('btn-recenter'),
      ladder: $('ladder-canvas'),
      overEyebrow: $('over-eyebrow'),
      overScore: $('over-score'),
      overSummary: $('over-summary'),
      overBest: $('over-best'),
      overBiggest: $('over-biggest'),
      overBatches: $('over-batches'),
      overTime: $('over-time'),
      overFruit: $('over-fruit'),
      newBest: $('new-best'),
      live: $('live')
    };

    const renderer = FJ.render.createRenderer({ canvas: el.canvas });
    const fx = FJ.fx.createFx({ reducedMotion: !!(reduceQuery && reduceQuery.matches) });
    const audio = FJ.audio.createAudio();

    let state = null;
    let overlayScreen = 'start';
    let best = Math.max(0, parseInt(readStorage(BEST_KEY) || '0', 10) || 0);
    let bestAtStart = best;
    let muted = readStorage(MUTE_KEY) === '1';
    let dragging = false;
    let dragPointerId = null;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragTiltX = 0;
    let dragTiltY = 0;
    const heldKeys = new Set();
    let currentTiltX = 0;
    let currentTiltY = 0;
    let hintDismissed = false;
    // Sensor state: calibrate the neutral hold on the first event after Play/Resume.
    let sensorListening = false;
    let sensorBaseline = null;
    let sensorLive = false;
    let sensorTiltX = 0;
    let sensorTiltY = 0;
    let sensorLastAt = 0;
    // idle | pending | awaiting | active | denied | unavailable
    let sensorState = 'idle';
    let sensorWaitSince = 0;
    let startingPlay = false;
    let playRequestId = 0;
    let renderDirty = true;
    // Debug setTilt holds its value until the player touches an input or starts a new game.
    let debugTiltLock = false;
    let debugTiltX = 0;
    let debugTiltY = 0;
    let lastFrame = 0;
    let smoothedFps = 60;
    let lastDebugUpdate = 0;
    let debugHandle = null;
    let debugRunCounter = 0;
    let debugFrozen = false;
    let keyboardModality = false;
    let restartArmed = false;
    let restartArmedTimer = 0;

    function resetRestartConfirm() {
      if (restartArmedTimer) clearTimeout(restartArmedTimer);
      restartArmedTimer = 0;
      restartArmed = false;
      if (el.restartLabel) el.restartLabel.textContent = 'Start over';
      if (el.restartBtn) el.restartBtn.classList.remove('is-armed');
    }

    const lastUi = {
      score: null,
      best: null,
      nextText: null,
      nextLabel: null,
      badgeText: null,
      nextClassKey: null,
      status: null,
      nextAria: null,
      nextDisabled: null,
      nextTitle: null
    };
    let lastDangerVisible = null;
    let lastDangerTransform = null;
    let lastBossVisible = null;
    let lastBossLeft = null;
    let lastBossTime = null;
    let lastBossTransform = null;
    let lastBossMilestone = 0;
    let lastHintVisible = null;

    audio.setMuted(muted);

    function focusElement(node) {
      if (!node) return;
      try {
        node.focus({ preventScroll: true });
      } catch {
        try {
          node.focus();
        } catch {
          /* ignore */
        }
      }
    }

    function isButtonTarget(target) {
      return !!(target && target.closest && target.closest('button, a, input, select, textarea'));
    }

    function randomSeed() {
      return 'game-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    }

    function setModality(useKeyboard) {
      if (keyboardModality === useKeyboard) return;
      keyboardModality = useKeyboard;
      el.app.classList.toggle('kbd', keyboardModality);
    }

    function syncMuteUi() {
      // SVG elements do not reflect the `hidden` IDL property, so toggle the attribute.
      // Every card with a sound control (start, menu, over) shares the same state.
      for (const button of el.soundButtons) {
        button.querySelectorAll('.sound-on-icon').forEach((icon) => icon.toggleAttribute('hidden', muted));
        button.querySelectorAll('.sound-off-icon').forEach((icon) => icon.toggleAttribute('hidden', !muted));
        // Constant label + aria-pressed is the WAI-ARIA toggle-button pattern; pressed means muted.
        button.setAttribute('aria-pressed', muted ? 'true' : 'false');
        button.setAttribute('aria-label', 'Mute sound');
        button.title = muted ? 'Unmute sound (M)' : 'Mute sound (M)';
        button.querySelectorAll('.sound-label').forEach((label) => {
          label.textContent = muted ? 'Sound off' : 'Sound on';
        });
      }
    }

    function toggleMute() {
      muted = !muted;
      audio.setMuted(muted);
      writeStorage(MUTE_KEY, muted ? '1' : '0');
      syncMuteUi();
      if (el.live) el.live.textContent = muted ? 'Sound off' : 'Sound on';
    }

    function syncBest() {
      if (state && state.score > best) {
        best = state.score;
        writeStorage(BEST_KEY, String(best));
      }
    }

    function syncBodyStatus() {
      el.app.dataset.status = state ? state.status : 'ready';
      el.menuBtn.disabled = !state || state.status !== 'playing';
      el.menuBtn.setAttribute('aria-expanded', overlayScreen === 'menu' ? 'true' : 'false');
    }

    function updateHud(force) {
      if (!state) return;
      if (force || lastUi.score !== state.score) {
        el.score.textContent = String(state.score);
        lastUi.score = state.score;
      }
      if (force || lastUi.best !== best) {
        el.best.textContent = String(best);
        lastUi.best = best;
      }
      const ready = state.status === 'ready';
      const over = state.status === 'over';
      const bossOn = !ready && !over && state.bossActive;
      const actionable = state.status === 'playing' && !state.bossActive && state.spawnQueue.length === 0;
      const spawning = state.status === 'playing' && !state.bossActive && state.spawnQueue.length > 0;
      const nextIsBoss = !bossOn && !ready && !over && (state.batches + 1) % CONFIG.BOSS_EVERY_BATCHES === 0;
      let nextLabel;
      let nextText;
      let badgeText;
      let nextAria;
      if (ready) {
        nextLabel = 'Next batch';
        nextText = '\u2014';
        badgeText = '#\u2013';
        nextAria = 'Next batch';
      } else if (over) {
        if (state.overReason === 'boss') {
          nextLabel = 'Boss';
          nextText = '0.0s';
          badgeText = state.bossRemaining + ' left';
          nextAria = 'Boss wave failed';
        } else {
          nextLabel = 'Next batch';
          nextText = '0.0s';
          badgeText = '#' + state.batches;
          nextAria = 'Next batch';
        }
      } else if (bossOn) {
        const remainingBoss = Math.max(0, state.bossTimer);
        nextLabel = 'Boss';
        nextText = remainingBoss.toFixed(1) + 's';
        badgeText = state.bossRemaining + ' left';
        nextAria = `Boss wave ${state.bossRound}: ${state.bossRemaining} fuse fruit left, ${Math.ceil(remainingBoss)} seconds. Touch two fuse fruit together to blow them up.`;
      } else {
        const remaining = Math.max(0, state.nextBatchTimer);
        nextText = remaining.toFixed(1) + 's';
        badgeText = '#' + state.batches;
        if (actionable) {
          nextLabel = nextIsBoss ? 'Start boss' : 'Dump early';
          nextAria = nextIsBoss
            ? `Start boss wave ${state.bossRound + 1} now (activate or press Space); auto-starts in ${remaining.toFixed(1)} seconds`
            : `Dump the next batch now (activate or press Space); auto-dumps in ${remaining.toFixed(1)} seconds`;
        } else if (spawning) {
          nextLabel = 'Landing\u2026';
          nextAria = `Batch landing, next batch in ${remaining.toFixed(1)} seconds`;
        } else {
          nextLabel = nextIsBoss ? 'Boss next' : 'Next batch';
          nextAria = `${nextIsBoss ? 'Boss wave' : 'Next batch'} in ${remaining.toFixed(1)} seconds`;
        }
      }
      if (force || lastUi.nextText !== nextText) {
        el.nextName.textContent = nextText;
        lastUi.nextText = nextText;
      }
      if (force || lastUi.nextLabel !== nextLabel) {
        el.nextLabel.textContent = nextLabel;
        lastUi.nextLabel = nextLabel;
      }
      if (force || lastUi.badgeText !== badgeText) {
        el.batchNum.textContent = badgeText;
        lastUi.badgeText = badgeText;
      }
      if (el.nextCard) {
        const classKey = `${bossOn ? 'b' : ''}${actionable ? 'a' : ''}${spawning ? 'w' : ''}`;
        if (force || lastUi.nextClassKey !== classKey) {
          el.nextCard.classList.toggle('is-boss', bossOn);
          el.nextCard.classList.toggle('is-actionable', actionable);
          el.nextCard.classList.toggle('is-waiting', spawning);
          lastUi.nextClassKey = classKey;
        }
        if (force || lastUi.nextAria !== nextAria) {
          el.nextCard.setAttribute('aria-label', nextAria);
          lastUi.nextAria = nextAria;
        }
        const nextDisabled = actionable ? 'false' : 'true';
        if (force || lastUi.nextDisabled !== nextDisabled) {
          el.nextCard.setAttribute('aria-disabled', nextDisabled);
          lastUi.nextDisabled = nextDisabled;
        }
        const nextTitle = actionable
          ? nextIsBoss
            ? 'Start the boss wave now (Space)'
            : 'Dump the next batch now (Space)'
          : spawning
            ? 'Batch still landing \u2014 dump unlocks when it finishes'
            : '';
        if (force || lastUi.nextTitle !== nextTitle) {
          el.nextCard.title = nextTitle;
          lastUi.nextTitle = nextTitle;
        }
      }
      if (force || lastUi.status !== state.status) {
        syncBodyStatus();
        lastUi.status = state.status;
      }
    }

    function updateDanger() {
      const show = !!state && state.overfillTimer >= DANGER_PILL_THRESHOLD && state.status === 'playing';
      if (lastDangerVisible !== show) {
        el.danger.hidden = !show;
        lastDangerVisible = show;
        if (el.alert) el.alert.textContent = show ? 'Clear the line! Fruit is above the rot line.' : '';
      }
      if (!show) return;
      const remaining = Math.max(0, CONFIG.OVERFILL_GRACE - state.overfillTimer);
      const text = remaining.toFixed(1) + 's';
      if (el.dangerTime.textContent !== text) el.dangerTime.textContent = text;
      const fraction = Math.max(0, Math.min(1, remaining / CONFIG.OVERFILL_GRACE));
      const transform = `scaleX(${fraction.toFixed(3)})`;
      if (lastDangerTransform !== transform) {
        el.dangerFill.style.transform = transform;
        lastDangerTransform = transform;
      }
    }

    function updateBoss() {
      const show = !!state && state.status === 'playing' && state.bossActive;
      if (lastBossVisible !== show) {
        el.boss.hidden = !show;
        lastBossVisible = show;
      }
      if (!show) {
        // Keep milestone state across a pause; reset only when the wave is gone or the run is over.
        if (!state || !state.bossActive || state.status === 'over') lastBossMilestone = 0;
        return;
      }
      if (state.bossTimer <= 10 && lastBossMilestone !== 10 && lastBossMilestone !== 5) {
        lastBossMilestone = 10;
        el.live.textContent = '10 seconds left to clear the fuse fruit.';
      }
      if (state.bossTimer <= 5 && lastBossMilestone !== 5) {
        lastBossMilestone = 5;
        el.live.textContent = '5 seconds left! Clear the fuse fruit!';
      }
      const left = String(state.bossRemaining);
      if (lastBossLeft !== left) {
        el.bossLeft.textContent = left;
        lastBossLeft = left;
      }
      const time = Math.max(0, state.bossTimer).toFixed(1) + 's';
      if (lastBossTime !== time) {
        el.bossTime.textContent = time;
        lastBossTime = time;
      }
      const fraction = state.bossTimeLimit > 0 ? Math.max(0, Math.min(1, state.bossTimer / state.bossTimeLimit)) : 0;
      const transform = `scaleX(${fraction.toFixed(3)})`;
      if (lastBossTransform !== transform) {
        el.bossFill.style.transform = transform;
        lastBossTransform = transform;
      }
    }

    function syncHintCopy() {
      if (!el.hintTouch) return;
      const sensorUsable = sensorState === 'pending' || sensorState === 'awaiting' || sensorState === 'active';
      const copy = sensorUsable ? 'Tip your phone to tumble \u00b7 drag also tilts' : 'Drag to tilt the crate';
      if (el.hintTouch.textContent !== copy) el.hintTouch.textContent = copy;
    }

    function setSensorState(next) {
      if (sensorState === next) return;
      sensorState = next;
      syncHintCopy();
    }

    function updateHint() {
      const show =
        !!state &&
        state.status === 'playing' &&
        !hintDismissed &&
        state.time < 6 &&
        state.overfillTimer < DANGER_PILL_THRESHOLD;
      if (lastHintVisible !== show) {
        el.hint.classList.toggle('is-hidden', !show);
        lastHintVisible = show;
      }
    }

    function fillOverCard() {
      syncBest();
      const newBest = state.score > bestAtStart && state.score > 0;
      const biggest = tiers.LIST[state.maxTier].name;
      const duration = formatClock(state.time);
      el.overScore.textContent = String(state.score);
      el.overBest.textContent = String(best);
      el.overBiggest.textContent = biggest;
      el.overBatches.textContent = String(state.batches);
      el.overTime.textContent = duration;
      el.newBest.hidden = !newBest;
      const summary = `Score ${state.score}. Best ${best}. Batches reached ${state.batches} in ${duration}. Biggest fruit ${biggest}.`;
      const prefix = state.overReason === 'boss' ? 'Boss wave failed. ' : '';
      if (el.overEyebrow) el.overEyebrow.textContent = state.overReason === 'boss' ? 'Boss wave failed!' : "Bin's full!";
      el.overSummary.textContent = prefix + summary;
      el.live.textContent = prefix + 'Game over. ' + summary;
      renderer.drawPreview(el.overFruit, state.maxTier);
    }

    function showOverlay(name) {
      overlayScreen = name || null;
      renderDirty = true;
      resetRestartConfirm();
      // Dialogs are modal: remove the HUD (stats/menu button) and canvas from the
      // accessibility/focus tree while a card is open; the hint is hidden separately while
      // dialogs are open. Every card carries its own actions (including its own sound toggle).
      el.hud.inert = Boolean(name);
      el.canvas.inert = Boolean(name);
      el.menuBtn.setAttribute('aria-expanded', overlayScreen === 'menu' ? 'true' : 'false');
      if (!name) {
        el.overlay.hidden = true;
        el.overlay.dataset.screen = 'none';
        return;
      }
      el.overlay.hidden = false;
      el.overlay.dataset.screen = name;
      for (const key of Object.keys(el.cards)) {
        el.cards[key].hidden = key !== name;
      }
      if (name === 'start') {
        renderer.drawLadder(el.ladder);
        focusElement(el.playBtn);
      } else if (name === 'menu') {
        if (el.bossMini) renderer.drawBossPreview(el.bossMini);
        focusElement(el.resumeBtn);
      } else if (name === 'over') {
        fillOverCard();
        focusElement(el.againBtn);
      }
    }

    function cancelDrag() {
      const pointerId = dragPointerId;
      dragging = false;
      dragPointerId = null;
      dragTiltX = 0;
      dragTiltY = 0;
      if (pointerId !== null) {
        try {
          el.canvas.releasePointerCapture(pointerId);
        } catch {
          /* ignore */
        }
      }
    }

    function clearHeldInput() {
      cancelDrag();
      heldKeys.clear();
    }

    function recenterTilt(announce) {
      clearHeldInput();
      sensorBaseline = null;
      sensorLive = false;
      sensorTiltX = 0;
      sensorTiltY = 0;
      if (sensorListening) {
        sensorWaitSince = performance.now();
        setSensorState('awaiting');
      }
      currentTiltX = 0;
      currentTiltY = 0;
      debugTiltLock = false;
      if (state) engine.setTilt(state, 0, 0);
      if (announce && el.live) {
        el.live.textContent = sensorListening ? 'Tilt recentered. Hold your phone comfortably.' : 'Tilt recentered.';
      }
      renderDirty = true;
    }

    function resetTiltInput() {
      currentTiltX = 0;
      currentTiltY = 0;
      debugTiltLock = false;
      sensorBaseline = null;
      sensorLive = false;
      sensorTiltX = 0;
      sensorTiltY = 0;
      sensorLastAt = 0;
      if (state) engine.setTilt(state, 0, 0);
    }

    function startNewGame(explicitSeed) {
      let seed;
      if (explicitSeed !== undefined && explicitSeed !== null) seed = explicitSeed;
      else if (seedParam !== null) seed = seedParam;
      else seed = randomSeed();

      state = engine.createGame({ seed });
      bestAtStart = best;
      debugFrozen = false;
      playRequestId++;
      startingPlay = false;
      setPlayBusy(false);
      clearHeldInput();
      resetTiltInput();
      hintDismissed = false;
      fx.clear();
      lastDangerVisible = null;
      lastDangerTransform = null;
      lastBossVisible = null;
      lastBossLeft = null;
      lastBossTime = null;
      lastBossTransform = null;
      lastBossMilestone = 0;
      lastHintVisible = null;
      el.danger.hidden = true;
      el.boss.hidden = true;
      if (el.live) el.live.textContent = '';
      if (el.alert) el.alert.textContent = '';
      lastFrame = 0;
      renderDirty = true;

      showOverlay('start');
      updateHud(true);
      updateDanger();
      updateBoss();
      updateHint();
      syncBodyStatus();
    }

    function restartRun() {
      resetRestartConfirm();
      startNewGame();
      beginPlay();
    }

    // "Start over" discards the current run, so it takes two taps (or two clicks/Enter/Space)
    // within three seconds; the first tap arms the button and re-labels it as a confirmation.
    function onRestartClick() {
      if (!restartArmed) {
        restartArmed = true;
        el.restartLabel.textContent = 'Tap again to start over';
        el.restartBtn.classList.add('is-armed');
        restartArmedTimer = setTimeout(resetRestartConfirm, 3000);
        return;
      }
      restartRun();
    }

    // ---------- orientation sensor ----------
    function onDeviceOrientation(event) {
      const gamma = event && event.gamma;
      const beta = event && event.beta;
      if (typeof gamma !== 'number' || typeof beta !== 'number' || !Number.isFinite(gamma) || !Number.isFinite(beta)) {
        return;
      }
      sensorLastAt = performance.now();
      debugTiltLock = false;
      setSensorState('active');
      if (!sensorBaseline) {
        // First valid event establishes the neutral hold; no tilt until the player actually leans.
        sensorBaseline = { gamma, beta };
        sensorTiltX = 0;
        sensorTiltY = 0;
        sensorLive = true;
        return;
      }
      sensorTiltX = clamp((gamma - sensorBaseline.gamma) / SENSOR_RANGE_DEG, -1, 1);
      sensorTiltY = clamp((beta - sensorBaseline.beta) / SENSOR_RANGE_DEG, -1, 1);
      sensorLive = true;
      if (Math.abs(sensorTiltX) > 0.25 || Math.abs(sensorTiltY) > 0.25) hintDismissed = true;
    }

    function enableOrientation() {
      if (sensorListening || typeof global.DeviceOrientationEvent === 'undefined') return;
      sensorListening = true;
      global.addEventListener('deviceorientation', onDeviceOrientation);
    }

    /**
     * Request/attach orientation input. Returns a promise when the browser exposes an async
     * permission request (iOS); otherwise attaches immediately and returns null.
     */
    function requestOrientationPermission() {
      const DOE = global.DeviceOrientationEvent;
      if (!DOE) {
        setSensorState('unavailable');
        return null;
      }
      if (sensorListening) {
        setSensorState('awaiting');
        return null;
      }
      if (typeof DOE.requestPermission === 'function') {
        setSensorState('pending');
        try {
          const request = DOE.requestPermission();
          if (request && typeof request.then === 'function') {
            return request
              .then((result) => {
                if (result === 'granted') {
                  enableOrientation();
                  sensorWaitSince = performance.now();
                  setSensorState('awaiting');
                  return true;
                }
                setSensorState('denied');
                return false;
              })
              .catch(() => {
                setSensorState('denied');
                return false;
              });
          }
        } catch {
          setSensorState('denied');
          return Promise.resolve(false);
        }
        setSensorState('denied');
        return null;
      }
      enableOrientation();
      setSensorState('awaiting');
      return null;
    }

    function setPlayBusy(busy) {
      if (!el.playBtn) return;
      el.playBtn.disabled = busy;
      el.playBtn.textContent = busy ? 'Waiting for motion\u2026' : 'Play';
    }

    function finishBeginPlay() {
      startingPlay = false;
      setPlayBusy(false);
      if (!state || state.status !== 'ready') return;
      engine.start(state);
      clearHeldInput();
      resetTiltInput();
      if (sensorListening) setSensorState('awaiting');
      hintDismissed = false;
      sensorWaitSince = performance.now();
      audio.unlock();
      audio.play('start');
      showOverlay(null);
      lastFrame = 0;
      renderDirty = true;
      updateHud(true);
      updateHint();
      syncBodyStatus();
      focusElement(el.canvas);
    }

    function beginPlay() {
      if (!state || state.status !== 'ready' || startingPlay) return;
      startingPlay = true;
      const reqId = ++playRequestId;
      if (!sensorListening) {
        const pending = requestOrientationPermission();
        if (pending && typeof pending.then === 'function') {
          // Wait for the motion prompt to settle so batch 1 does not tick down under the dialog.
          const ticket = state;
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (reqId !== playRequestId) return;
            if (state !== ticket) {
              startingPlay = false;
              setPlayBusy(false);
              return;
            }
            finishBeginPlay();
          };
          const onTimeout = () => {
            if (settled) return;
            // No answer after 4 s: start anyway and let the hint fall back to drag.
            if (sensorState === 'pending') setSensorState('unavailable');
            done();
          };
          const timer = setTimeout(onTimeout, 4000);
          pending.then(done, done);
          setPlayBusy(true);
          renderDirty = true;
          return;
        }
      } else {
        setSensorState('awaiting');
      }
      finishBeginPlay();
    }

    function openMenu() {
      if (!state || state.status !== 'playing' || overlayScreen) return;
      engine.pause(state);
      clearHeldInput();
      syncBodyStatus();
      showOverlay('menu');
      updateDanger();
      updateHint();
      audio.play('pause');
    }

    function resumeGame() {
      if (!state || state.status !== 'paused') return;
      engine.resume(state);
      clearHeldInput();
      // Re-zero the neutral sensor hold so a changed posture does not yank the pile.
      recenterTilt(false);
      sensorWaitSince = performance.now();
      if (!sensorListening) requestOrientationPermission();
      audio.unlock();
      showOverlay(null);
      lastFrame = 0;
      syncBodyStatus();
      updateHud(true);
      audio.play('resume');
      focusElement(el.canvas);
    }

    function togglePause() {
      if (state && state.status === 'playing') openMenu();
      else if (state && state.status === 'paused') resumeGame();
    }

    function endGame() {
      if (!state || overlayScreen === 'over') return;
      clearHeldInput();
      syncBest();
      updateHud(true);
      updateDanger();
      updateHint();
      showOverlay('over');
      syncBodyStatus();
    }

    function handleEvents(events) {
      if (!events || events.length === 0) return;
      const announcements = [];
      let mergeRun = 0;
      let mergeGained = 0;
      let mergeScore = 0;
      let mergeLastTier = 0;
      let annRun = 0;
      let annGained = 0;
      let annScore = 0;
      let gameOver = false;
      const flushRuns = () => {
        if (mergeRun > 0) {
          if (mergeRun === 1) {
            announcements.push(`Merged into ${tiers.LIST[mergeLastTier].name}. Plus ${mergeGained}. Score ${mergeScore}.`);
          } else {
            announcements.push(`Merged ${mergeRun} times. Plus ${mergeGained}. Score ${mergeScore}.`);
          }
          mergeRun = 0;
        }
        if (annRun > 0) {
          if (annRun === 1) {
            announcements.push(`Fuse fruit annihilated. Plus ${annGained}. Score ${annScore}.`);
          } else {
            announcements.push(`Fuse fruit annihilated ${annRun} times. Plus ${annGained}. Score ${annScore}.`);
          }
          annRun = 0;
        }
      };
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === 'merge') {
          if (annRun > 0) flushRuns();
          fx.emitMerge(ev);
          audio.play('merge', { tier: ev.tier, combo: fx.getChain() });
          mergeRun++;
          mergeGained += ev.gained;
          mergeScore = ev.score;
          mergeLastTier = ev.tier;
        } else if (ev.type === 'annihilate') {
          if (mergeRun > 0) flushRuns();
          fx.emitAnnihilate(ev);
          audio.play('annihilate');
          annRun++;
          annGained += ev.gained;
          annScore = ev.score;
        } else if (ev.type === 'boss-clear') {
          flushRuns();
          fx.emitBossClear(ev);
          audio.play('boss-clear');
          announcements.push(`Boss wave ${ev.round} cleared! Plus ${ev.bonus}. Score ${ev.score}.`);
        } else if (ev.type === 'spawn') {
          if (ev.boss) fx.emitBossSpawn(ev);
        } else if (ev.type === 'batch') {
          flushRuns();
          if (ev.boss) {
            audio.play('boss');
            announcements.push(
              `Boss wave ${ev.bossRound}! Pair ${ev.count} fuse fruit in ${Math.round(state.bossTimeLimit)} seconds \u2014 touch two fuse fruit together to blow them up. If any remain when time runs out, the run ends.`
            );
          } else {
            audio.play('batch');
            announcements.push(`Batch ${ev.index} incoming with ${ev.count} fruit.`);
          }
        } else if (ev.type === 'gameover') {
          fx.emitGameOver();
          audio.play('gameover');
          endGame();
          gameOver = true;
          break;
        }
      }
      // endGame already wrote the complete game-over summary to #live; never overwrite it with other events.
      if (gameOver) return;
      flushRuns();
      if (announcements.length > 0) el.live.textContent = announcements.join(' ');
    }

    function attemptEarlyDump() {
      if (!state || state.status !== 'playing' || overlayScreen) {
        return { type: 'reject', reason: 'not-playing' };
      }
      const result = engine.requestEarlyDump(state);
      if (result.type === 'dump') {
        audio.unlock();
        updateHud(true);
      } else {
        audio.play('deny');
        if (result.reason === 'spawning') el.live.textContent = 'Still landing \u2014 wait for this batch to finish.';
        else if (result.reason === 'boss') el.live.textContent = 'Clear the fuse fruit before dumping.';
        if (el.nextCard) {
          el.nextCard.classList.remove('is-nudge');
          void el.nextCard.offsetWidth;
          el.nextCard.classList.add('is-nudge');
        }
      }
      return result;
    }

    // ---------- input ----------
    function inBottomMargin(event) {
      const rect = el.canvas.getBoundingClientRect();
      const view = renderer.getView();
      const worldBottom = rect.top + view.oy + WORLD.H * view.scale;
      return event.clientY > worldBottom;
    }

    function onPointerDown(event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (!state || state.status !== 'playing' || overlayScreen) return;
      // One active pointer owns the tilt. A thumb resting in the bottom margin never claims it,
      // so a second finger on the playfield can still start dragging.
      if (dragging) return;
      if (inBottomMargin(event)) return;
      audio.unlock();
      debugTiltLock = false;
      clearHeldInput();
      dragging = true;
      dragPointerId = event.pointerId;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      try {
        el.canvas.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture is best-effort */
      }
      focusElement(el.canvas);
      event.preventDefault();
    }

    function onPointerMove(event) {
      if (!state || state.status !== 'playing' || overlayScreen) return;
      if (dragging && event.pointerId === dragPointerId) {
        const dx = event.clientX - dragStartX;
        const dy = event.clientY - dragStartY;
        dragTiltX = clamp(dx / DRAG_RANGE_PX, -1, 1);
        dragTiltY = clamp(dy / DRAG_RANGE_PX, -1, 1);
        if (Math.abs(dragTiltX) > 0.15 || Math.abs(dragTiltY) > 0.15) hintDismissed = true;
        event.preventDefault();
      }
    }

    function onPointerUp(event) {
      if (!dragging || event.pointerId !== dragPointerId) return;
      dragging = false;
      dragPointerId = null;
      dragTiltX = 0;
      dragTiltY = 0;
      try {
        el.canvas.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      event.preventDefault();
    }

    function onPointerCancel(event) {
      if (event.pointerId !== dragPointerId) return;
      dragging = false;
      dragPointerId = null;
      dragTiltX = 0;
      dragTiltY = 0;
      try {
        el.canvas.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    }

    function normalizeKey(key) {
      return typeof key === 'string' && key.length === 1 ? key.toLowerCase() : key;
    }

    function tiltKeyDirection(key) {
      const k = normalizeKey(key);
      if (k === 'ArrowLeft' || k === 'a') return [-1, 0];
      if (k === 'ArrowRight' || k === 'd') return [1, 0];
      if (k === 'ArrowUp' || k === 'w') return [0, -1];
      if (k === 'ArrowDown' || k === 's') return [0, 1];
      return null;
    }

    function computeInputTarget(now) {
      if (dragging) return { x: dragTiltX, y: dragTiltY };
      let kx = 0;
      let ky = 0;
      for (const key of heldKeys) {
        const dir = tiltKeyDirection(key);
        if (!dir) continue;
        kx += dir[0];
        ky += dir[1];
      }
      if (kx !== 0 || ky !== 0) {
        const len = Math.hypot(kx, ky) || 1;
        return { x: kx / len, y: ky / len };
      }
      if (sensorLive && now - sensorLastAt <= SENSOR_STALE_MS) {
        return { x: sensorTiltX, y: sensorTiltY };
      }
      if (debugTiltLock) return { x: debugTiltX, y: debugTiltY };
      return { x: 0, y: 0 };
    }

    function trapFocus(event) {
      const card = overlayScreen ? el.cards[overlayScreen] : null;
      if (!card) return;
      const scope = Array.from(card.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')).filter(
        (node) => node.offsetParent !== null
      );
      if (scope.length === 0) {
        event.preventDefault();
        return;
      }
      const activeIndex = scope.indexOf(document.activeElement);
      let nextIndex;
      if (event.shiftKey) nextIndex = activeIndex <= 0 ? scope.length - 1 : activeIndex - 1;
      else nextIndex = activeIndex === -1 || activeIndex === scope.length - 1 ? 0 : activeIndex + 1;
      event.preventDefault();
      focusElement(scope[nextIndex]);
    }

    function onKeyDown(event) {
      const key = event.key;
      const tiltDir = tiltKeyDirection(key);
      // Auto-repeat may keep holding a tilt direction and Tab must stay inside an open dialog,
      // but it must never machine-gun pause/mute toggles or other keys.
      if (event.repeat && !tiltDir && key !== 'Tab') {
        if (key === ' ' || key === 'Spacebar' || key === 'Enter') event.preventDefault();
        return;
      }
      if (key === 'm' || key === 'M') {
        toggleMute();
        event.preventDefault();
        return;
      }

      if (overlayScreen) {
        if (key === 'Tab') {
          trapFocus(event);
        } else if ((key === 'Escape' || key === 'p' || key === 'P') && overlayScreen === 'menu') {
          event.preventDefault();
          resumeGame();
        }
        return;
      }

      if (!state) return;
      if (tiltDir) {
        // Starting a new tilt key releases an active drag; OS auto-repeat must not.
        if (!event.repeat) cancelDrag();
        debugTiltLock = false;
        heldKeys.add(normalizeKey(key));
        hintDismissed = true;
        event.preventDefault();
      } else if (key === 'r' || key === 'R') {
        if (state.status === 'playing') {
          recenterTilt(true);
          event.preventDefault();
        }
      } else if (key === ' ' || key === 'Spacebar' || key === 'Enter') {
        if (isButtonTarget(event.target)) return;
        event.preventDefault();
        if (state.status === 'playing') attemptEarlyDump();
      } else if (key === 'p' || key === 'P' || key === 'Escape') {
        event.preventDefault();
        togglePause();
      }
    }

    function onKeyUp(event) {
      const key = normalizeKey(event.key);
      if (tiltKeyDirection(key)) heldKeys.delete(key);
    }

    function onWindowBlur() {
      clearHeldInput();
    }

    function onResize() {
      renderer.resize();
      renderDirty = true;
      if (!state) return;
      if (overlayScreen === 'start') renderer.drawLadder(el.ladder);
      if (overlayScreen === 'menu' && el.bossMini) renderer.drawBossPreview(el.bossMini);
      if (overlayScreen === 'over') renderer.drawPreview(el.overFruit, state.maxTier);
    }

    function onVisibilityChange() {
      if (document.hidden && state && state.status === 'playing') openMenu();
      lastFrame = 0;
    }

    function onMotionPreferenceChange(event) {
      fx.setReducedMotion(!!event.matches);
    }

    function debugText() {
      const s = state;
      const overfull = engine.countOverfull(s);
      const g = engine.gravityDir(s.tiltX, s.tiltY);
      return (
        `fps ${smoothedFps.toFixed(0)}  status ${s.status}  t ${s.time.toFixed(2)}s  score ${s.score}  best ${best}\n` +
        `bodies ${s.bodies.length}  overfull ${overfull}  overfill ${s.overfillTimer.toFixed(2)}/${CONFIG.OVERFILL_GRACE}  pending ${s.spawnQueue.length}\n` +
        `batch ${s.batches}  next ${Math.max(0, s.nextBatchTimer).toFixed(2)}s  tilt ${s.tiltX.toFixed(2)},${s.tiltY.toFixed(2)}  g ${g.x.toFixed(2)},${g.y.toFixed(2)}\n` +
        `boss ${s.bossRound} ${s.bossActive ? 'ACTIVE ' + s.bossRemaining + '/' + s.bossTotal + ' ' + s.bossTimer.toFixed(1) + 's' : 'idle'}  merges ${s.merges}  seed ${s.seed}`
      );
    }

    function snapshot() {
      const s = state;
      const g = engine.gravityDir(s.tiltX, s.tiltY);
      return {
        status: s.status,
        time: +s.time.toFixed(4),
        score: s.score,
        best,
        batches: s.batches,
        bossRound: s.bossRound,
        bossActive: s.bossActive,
        bossTotal: s.bossTotal,
        bossRemaining: s.bossRemaining,
        bossTimer: +Math.max(0, s.bossTimer).toFixed(4),
        bossTimeLimit: +s.bossTimeLimit.toFixed(4),
        overReason: s.overReason,
        merges: s.merges,
        maxTier: s.maxTier,
        tiltX: +s.tiltX.toFixed(3),
        tiltY: +s.tiltY.toFixed(3),
        gravityX: +g.x.toFixed(4),
        gravityY: +g.y.toFixed(4),
        nextBatchTimer: +Math.max(0, s.nextBatchTimer).toFixed(4),
        batchInterval: +s.batchInterval.toFixed(4),
        pendingSpawns: s.spawnQueue.length,
        overfillTimer: +s.overfillTimer.toFixed(4),
        overfillRemaining: +Math.max(0, CONFIG.OVERFILL_GRACE - s.overfillTimer).toFixed(4),
        rngState: s.rngState,
        nextId: s.nextId,
        seed: s.seed,
        accumulator: +s.accumulator.toFixed(5),
        frozen: debugFrozen,
        fx: fx.getDebug(),
        overfullCount: engine.countOverfull(s),
        bodies: s.bodies.map((b) => ({
          id: b.id,
          tier: b.tier,
          x: +b.x.toFixed(3),
          y: +b.y.toFixed(3),
          vx: +b.vx.toFixed(3),
          vy: +b.vy.toFixed(3),
          r: b.r,
          angle: +b.angle.toFixed(3),
          spin: +b.spin.toFixed(3),
          boss: b.boss,
          countable: b.countable
        }))
      };
    }

    function forceGameOver() {
      if (!state || (state.status !== 'playing' && state.status !== 'paused')) return snapshot();
      state.status = 'over';
      state.overReason = 'overfill';
      state.overfillTimer = CONFIG.OVERFILL_GRACE;
      state.overTime = state.time;
      state.accumulator = 0;
      clearHeldInput();
      syncBest();
      fx.emitGameOver();
      audio.play('gameover');
      endGame();
      updateDanger();
      updateBoss();
      updateHint();
      return snapshot();
    }

    const debugApi = {
      snapshot,
      newGame(seed) {
        debugRunCounter++;
        startNewGame(seed === undefined ? 'debug-' + debugRunCounter : seed);
        return snapshot();
      },
      start() {
        beginPlay();
        return snapshot();
      },
      pause() {
        openMenu();
        return snapshot();
      },
      resume() {
        resumeGame();
        return snapshot();
      },
      setTilt(x, y) {
        clearHeldInput();
        engine.setTilt(state, Number(x), Number(y));
        debugTiltLock = true;
        debugTiltX = state.tiltX;
        debugTiltY = state.tiltY;
        currentTiltX = state.tiltX;
        currentTiltY = state.tiltY;
        return { x: state.tiltX, y: state.tiltY };
      },
      step(seconds) {
        if (!state) return snapshot();
        const events = engine.run(state, Number(seconds) || 0);
        if (events.length) handleEvents(events);
        // Debug stepping skips wall-clock time; clear transient FX so popups do not pile up.
        if ((Number(seconds) || 0) >= 0.1) fx.clear();
        renderDirty = true;
        syncBest();
        updateHud(true);
        updateDanger();
        updateBoss();
        updateHint();
        return snapshot();
      },
      nextBatch() {
        if (!state) return null;
        const info = engine.forceNextBatch(state);
        renderDirty = true;
        updateHud(true);
        updateBoss();
        return info;
      },
      addFruit(tier, x, y, options) {
        const body = engine.addFruit(state, tier, x, y, options || {});
        renderDirty = true;
        return { id: body.id, tier: body.tier, x: body.x, y: body.y, boss: body.boss };
      },
      addBossFruit(x, y, options) {
        const body = engine.addBossFruit(state, Number(x), Number(y), options || {});
        renderDirty = true;
        return { id: body.id, tier: body.tier, x: body.x, y: body.y, boss: body.boss };
      },
      setOverfill(seconds) {
        state.overfillTimer = Math.max(0, Math.min(CONFIG.OVERFILL_GRACE, Number(seconds) || 0));
        renderDirty = true;
        updateDanger();
        return state.overfillTimer;
      },
      clearSpawns() {
        state.spawnQueue = [];
        state.spawnTimer = 0;
        state.nextBatchTimer = CONFIG.BATCH_BASE_INTERVAL;
        renderDirty = true;
        updateHud(true);
        return snapshot();
      },
      clearBodies() {
        state.bodies = [];
        state.spawnQueue = [];
        state.spawnTimer = 0;
        state.nextBatchTimer = CONFIG.BATCH_BASE_INTERVAL;
        renderDirty = true;
        updateHud(true);
        return snapshot();
      },
      dangerDemo() {
        if (!state || state.status !== 'playing') return snapshot();
        // Deterministic demo board: stop batches, clear the crate and build one three-Dragon
        // tower (top fruit over the rim) so only the tower drives the rot timer.
        state.spawnQueue = [];
        state.spawnTimer = 0;
        state.nextBatchTimer = CONFIG.BATCH_BASE_INTERVAL;
        state.bodies = [];
        state.score = 0;
        state.merges = 0;
        state.overfillTimer = 0;
        state.overReason = null;
        state.bossRound = 0;
        state.bossActive = false;
        state.bossTotal = 0;
        state.bossRemaining = 0;
        state.bossTimer = 0;
        state.bossTimeLimit = 0;
        const tier = tiers.MAX_TIER;
        state.maxTier = Math.max(state.maxTier, tier);
        const ext = engine.tierExtents(tier, 0);
        const height = ext.maxY - ext.minY;
        const restY = WORLD.FLOOR_Y - ext.maxY;
        for (let row = 0; row < 3; row++) {
          engine.addFruit(state, tier, WORLD.W / 2, restY - row * height);
        }
        const events = engine.run(state, 0.25);
        if (events.length) handleEvents(events);
        renderDirty = true;
        updateHud(true);
        updateDanger();
        updateBoss();
        updateHint();
        return snapshot();
      },
      forceGameOver,
      freeze(value) {
        debugFrozen = !!value;
        renderDirty = true;
        return debugFrozen;
      },
      world: WORLD,
      config: CONFIG,
      tiers: Object.freeze(tiers.LIST.map((t) => Object.freeze({ ...t }))),
      version: engine.ENGINE_VERSION
    };

    function fxActive() {
      const info = fx.getDebug();
      return info.particles + info.rings + info.texts + info.pops > 0 || info.shaking;
    }

    function tick(now) {
      global.requestAnimationFrame(tick);
      if (!state) return;
      if (!lastFrame) lastFrame = now;
      const rawDt = Math.max(0, (now - lastFrame) / 1000);
      lastFrame = now;
      if (rawDt > 0.0001) {
        const instant = 1 / rawDt;
        smoothedFps += (Math.min(instant, 240) - smoothedFps) * 0.06;
      }

      if (state.status === 'playing') {
        if (!debugFrozen) {
          if (sensorState === 'awaiting' && now - sensorWaitSince > 1500) {
            setSensorState('unavailable');
          }
          const target = computeInputTarget(now);
          const k = 1 - Math.exp(-Math.min(rawDt, 0.05) * TILT_SMOOTH_RATE);
          currentTiltX += (target.x - currentTiltX) * k;
          currentTiltY += (target.y - currentTiltY) * k;
          engine.setTilt(state, currentTiltX, currentTiltY);
          // The engine applies its own 0.1 s / 12-step frame cap and accumulator.
          const events = engine.advance(state, rawDt);
          if (events.length) handleEvents(events);
          fx.update(rawDt);
          syncBest();
        }
      } else if (state.status === 'over' && !debugFrozen) {
        const wasActive = fxActive();
        fx.update(rawDt);
        if (wasActive && !fxActive()) renderDirty = true;
      }

      updateHud(false);
      updateDanger();
      updateBoss();
      updateHint();
      const shouldRender = state.status === 'playing' || renderDirty || (state.status === 'over' && fxActive());
      if (shouldRender) {
        renderer.render(state, { fx, time: now / 1000, reducedMotion: !!(reduceQuery && reduceQuery.matches) });
        renderDirty = false;
      }
      if (debugHandle && now - lastDebugUpdate > 140) {
        lastDebugUpdate = now;
        debugHandle.update(debugText());
      }
    }

    // ---------- wiring ----------
    syncMuteUi();
    syncHintCopy();
    el.playBtn.addEventListener('click', beginPlay);
    el.resumeBtn.addEventListener('click', resumeGame);
    el.restartBtn.addEventListener('click', onRestartClick);
    if (el.recenterBtn) {
      el.recenterBtn.addEventListener('click', () => {
        audio.unlock();
        recenterTilt(true);
      });
    }
    el.againBtn.addEventListener('click', restartRun);
    el.menuBtn.addEventListener('click', () => {
      openMenu();
    });
    if (el.nextCard) {
      el.nextCard.addEventListener('click', () => {
        attemptEarlyDump();
      });
      el.nextCard.addEventListener('animationend', () => el.nextCard.classList.remove('is-nudge'));
    }
    for (const button of el.soundButtons) {
      button.addEventListener('click', () => {
        audio.unlock();
        toggleMute();
      });
    }

    // Track input modality so the playfield focus outline only appears for keyboard players.
    global.addEventListener('keydown', () => setModality(true), true);
    global.addEventListener('pointerdown', () => setModality(false), true);

    el.canvas.addEventListener('pointerdown', onPointerDown);
    el.canvas.addEventListener('pointermove', onPointerMove);
    el.canvas.addEventListener('pointerup', onPointerUp);
    el.canvas.addEventListener('pointercancel', onPointerCancel);
    el.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    global.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    global.addEventListener('resize', onResize);
    if (reduceQuery) {
      if (typeof reduceQuery.addEventListener === 'function') reduceQuery.addEventListener('change', onMotionPreferenceChange);
      else if (typeof reduceQuery.addListener === 'function') reduceQuery.addListener(onMotionPreferenceChange);
    }

    if (debugMode) {
      debugHandle = FJ.debug.init(debugApi);
    }

    startNewGame();
    global.requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(globalThis);
