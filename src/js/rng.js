(function (global) {
  'use strict';

  const FJ = (global.FruitJumble = global.FruitJumble || {});

  /**
   * Explicit-state mulberry32 PRNG. No hidden state, no Math.random.
   * Functions take an object with a numeric `rngState` property and mutate it.
   */

  function hashSeed(seed) {
    if (typeof seed === 'number' && Number.isFinite(seed)) {
      return (Math.floor(seed) >>> 0) || 1;
    }
    const text = String(seed == null ? 'fruit-jumble' : seed);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    // Final avalanche so nearby strings ("seed-1", "seed-2") look unrelated.
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) || 1;
  }

  function next(state) {
    let t = (state.rngState = (state.rngState + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function int(state, maxExclusive) {
    if (!(maxExclusive > 0)) return 0;
    return Math.min(maxExclusive - 1, Math.floor(next(state) * maxExclusive));
  }

  function pickWeighted(state, weights) {
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i];
    let roll = next(state) * total;
    for (let i = 0; i < weights.length; i++) {
      roll -= weights[i];
      if (roll < 0) return i;
    }
    return weights.length - 1;
  }

  FJ.rng = Object.freeze({ hashSeed, next, int, pickWeighted });
})(globalThis);
