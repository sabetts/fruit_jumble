/**
 * Import the browser-safe engine sources in Node and return the shared namespace.
 * Source modules are IIFEs attached to globalThis.FruitJumble so the exact same files
 * run in the browser bundle and in Node tests/tools.
 */
import '../../src/js/tiers.js';
import '../../src/js/rng.js';
import '../../src/js/engine.js';

export const FJ = globalThis.FruitJumble;
export const { engine, tiers, rng } = FJ;
export const CONFIG = engine.CONFIG;
export const WORLD = engine.WORLD;
