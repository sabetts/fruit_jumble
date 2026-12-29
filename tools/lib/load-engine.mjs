/**
 * Import the browser-safe engine sources in Node and return the shared namespace.
 * Source modules are IIFEs attached to globalThis.ShakeIt so the exact same files
 * run in the browser bundle and in Node tests/tools.
 */
import '../../src/js/tiers.js';
import '../../src/js/rng.js';
import '../../src/js/engine.js';

export const SI = globalThis.ShakeIt;
export const { engine, tiers, rng } = SI;
export const CONFIG = engine.CONFIG;
export const WORLD = engine.WORLD;
