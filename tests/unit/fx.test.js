import test from 'node:test';
import assert from 'node:assert/strict';

import '../../src/js/tiers.js';
import '../../src/js/fx.js';

const { fx, tiers } = globalThis.FruitJumble;

function mergeEvent(tier = 1, bodyId = 7) {
  const def = tiers.LIST[tier];
  return {
    type: 'merge',
    x: 240,
    y: 500,
    tier,
    fromTier: tier - 1,
    gained: tiers.pointsFor(tier),
    score: tiers.pointsFor(tier),
    bodyId,
    mergedIds: [bodyId - 2, bodyId - 1]
  };
}

test('merge scale pop peaks mid-animation and returns to 1 after its short lifetime', () => {
  const effects = fx.createFx();
  assert.equal(effects.getPopScale(7), 1, 'no pop before a merge');
  effects.emitMerge(mergeEvent(1, 7));
  assert.equal(effects.getDebug().pops, 1);
  for (let i = 0; i < 3; i++) effects.update(0.04);
  const peak = effects.getPopScale(7);
  assert.ok(peak > 1.3 && peak < 1.36, `expected a visible pop near 1.34, got ${peak}`);
  for (let i = 0; i < 3; i++) effects.update(0.04);
  assert.equal(effects.getPopScale(7), 1, 'pop is removed after 0.24 s');
  assert.equal(effects.getDebug().pops, 0);
});

test('larger fruit get a gentler scale pop so bursts stay near the bin', () => {
  const small = fx.createFx();
  small.emitMerge(mergeEvent(1, 1));
  for (let i = 0; i < 3; i++) small.update(0.04);
  const big = fx.createFx();
  big.emitMerge(mergeEvent(10, 1));
  for (let i = 0; i < 3; i++) big.update(0.04);
  const smallPeak = small.getPopScale(1);
  const bigPeak = big.getPopScale(1);
  assert.ok(bigPeak > 1.1 && bigPeak < smallPeak, `big ${bigPeak} should be gentler than small ${smallPeak}`);
});

test('reduced motion suppresses pops and clears an in-flight pop when toggled', () => {
  const reduced = fx.createFx({ reducedMotion: true });
  reduced.emitMerge(mergeEvent(1, 3));
  assert.equal(reduced.getDebug().pops, 0);
  assert.equal(reduced.getPopScale(3), 1);

  const toggled = fx.createFx();
  toggled.emitMerge(mergeEvent(1, 3));
  for (let i = 0; i < 3; i++) toggled.update(0.04);
  assert.ok(toggled.getPopScale(3) > 1.25);
  toggled.setReducedMotion(true);
  assert.equal(toggled.getDebug().pops, 0);
  assert.equal(toggled.getPopScale(3), 1);
});

test('boss spawn, annihilation and clear effects respect reduced motion', () => {
  const normal = fx.createFx();
  normal.emitBossSpawn({ x: 100, y: 300, r: 32 });
  normal.emitAnnihilate({ x: 150, y: 500, r: 32, gained: 25 });
  normal.emitBossClear({ x: 150, y: 500, r: 32, bonus: 50 });
  const state = normal.getDebug();
  assert.ok(state.rings >= 3, 'boss events create rings');
  assert.ok(state.texts >= 2, 'annihilate and clear create score texts');
  assert.ok(state.particles > 0, 'normal motion shows particles');
  assert.equal(state.shaking, true);

  const reduced = fx.createFx({ reducedMotion: true });
  reduced.emitBossSpawn({ x: 100, y: 300, r: 32 });
  reduced.emitAnnihilate({ x: 150, y: 500, r: 32, gained: 25 });
  reduced.emitBossClear({ x: 150, y: 500, r: 32, bonus: 50 });
  const rstate = reduced.getDebug();
  assert.ok(rstate.rings >= 3);
  assert.ok(rstate.texts >= 2);
  assert.equal(rstate.particles, 0);
  assert.equal(rstate.shaking, false);
});
