(function (global) {
  'use strict';

  const FJ = (global.FruitJumble = global.FruitJumble || {});

  /**
   * Debug-only panel + window.__fruitJumble hook. main.js calls init() only when the URL
   * contains ?debug=1, so normal play ships with no debug globals or controls.
   */
  function init(api) {
    // Created only in debug mode, so normal play ships with no debug DOM at all.
    const stage = document.getElementById('stage');
    if (!stage) return null;
    let panel = document.getElementById('debug-panel');
    if (!panel) {
      panel = document.createElement('aside');
      panel.id = 'debug-panel';
      panel.className = 'debug-panel';
      panel.setAttribute('aria-label', 'Debug tools');
      stage.insertBefore(panel, document.getElementById('live'));
    }
    panel.hidden = false;
    panel.textContent = '';

    const stats = document.createElement('pre');
    stats.className = 'debug-stats';
    stats.dataset.testid = 'debug-stats';
    stats.textContent = 'booting debug…';

    let visible = true;
    const toggle = () => {
      visible = !visible;
      panel.hidden = !visible;
    };

    const actions = [
      ['Run 1s', () => api.step(1)],
      ['Batch', () => api.nextBatch()],
      ['Danger', () => api.dangerDemo()],
      ['Game over', () => api.forceGameOver()]
    ];
    actions.map(([label, fn]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.addEventListener('click', () => {
        try {
          fn();
        } catch (error) {
          stats.textContent = 'debug error: ' + (error && error.message ? error.message : error);
        }
      });
      panel.append(btn);
      return btn;
    });
    const hideButton = document.createElement('button');
    hideButton.type = 'button';
    hideButton.textContent = 'Hide `';
    hideButton.addEventListener('click', toggle);
    panel.prepend(stats);
    panel.append(hideButton);

    global.addEventListener('keydown', (event) => {
      if (event.key === '`' || event.key === '~') {
        event.preventDefault();
        toggle();
      }
    });

    const hook = Object.freeze({
      snapshot: () => api.snapshot(),
      newGame: (seed) => api.newGame(seed),
      start: () => api.start(),
      pause: () => api.pause(),
      resume: () => api.resume(),
      setTilt: (x, y) => api.setTilt(x, y),
      step: (seconds) => api.step(seconds),
      nextBatch: () => api.nextBatch(),
      clearSpawns: () => api.clearSpawns(),
      clearBodies: () => api.clearBodies(),
      addFruit: (tier, x, y, options) => api.addFruit(tier, x, y, options),
      addBossFruit: (x, y, options) => api.addBossFruit(x, y, options),
      setOverfill: (seconds) => api.setOverfill(seconds),
      dangerDemo: () => api.dangerDemo(),
      forceGameOver: () => api.forceGameOver(),
      freeze: (value) => api.freeze(value),
      world: api.world,
      config: api.config,
      tiers: api.tiers,
      version: api.version
    });
    global.__fruitJumble = hook;

    return {
      hook,
      toggle,
      update(text) {
        if (visible) stats.textContent = text;
      }
    };
  }

  FJ.debug = Object.freeze({ init });
})(globalThis);
