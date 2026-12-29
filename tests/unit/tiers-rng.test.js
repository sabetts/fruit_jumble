import test from 'node:test';
import assert from 'node:assert/strict';

import '../../src/js/tiers.js';
import '../../src/js/rng.js';

const { tiers, rng } = globalThis.FruitJumble;

test('tier ladder is ordered, sized for the crate and starts with five dealable fruit', () => {
  assert.equal(tiers.LIST.length, 13);
  assert.equal(tiers.COUNT, 13);
  assert.equal(tiers.MAX_TIER, 12);
  assert.equal(tiers.DROPPABLE_COUNT, 5);
  assert.deepEqual(
    tiers.LIST.map((t) => t.id),
    ['cherry', 'strawberry', 'grape', 'lime', 'lemon', 'banana', 'peach', 'orange', 'apple', 'pear', 'pineapple', 'watermelon', 'dragonfruit']
  );
  for (let i = 0; i < tiers.LIST.length; i++) {
    const t = tiers.LIST[i];
    assert.ok(t.r > 0, `${t.id} has a radius`);
    assert.ok(t.color && t.dark && t.light, `${t.id} has palette colors`);
    if (i > 0) assert.ok(t.r > tiers.LIST[i - 1].r, `${t.id} is larger than ${tiers.LIST[i - 1].id}`);
    if (i < tiers.DROPPABLE_COUNT) assert.ok(t.weight > 0, `${t.id} is dealable`);
    else assert.equal(t.weight, 0, `${t.id} is merge-only`);
  }
  assert.equal(tiers.WEIGHTS.reduce((a, b) => a + b, 0), 100);
  // The largest fruit must fit between the walls with room to spare, and two cannot sit side by side.
  assert.ok(tiers.LIST.at(-1).r * 2 < 364);
  assert.ok(tiers.LIST.at(-1).r * 4 > 364);
  assert.deepEqual(tiers.MERGE_POINTS, [0, 1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78]);
  assert.equal(tiers.SHAPES.length, tiers.COUNT);
  for (let i = 0; i < tiers.COUNT; i++) {
    const shape = tiers.SHAPES[i];
    assert.ok(Array.isArray(shape) && shape.length >= 1 && shape.length <= 9, `${tiers.LIST[i].id} shape circles`);
    for (const circle of shape) {
      assert.ok(Number.isFinite(circle.x) && Number.isFinite(circle.y) && circle.r > 0, `${tiers.LIST[i].id} shape numbers`);
    }
  }
  assert.equal(tiers.SHAPES[1].length, 3, 'Strawberry uses two shoulder circles + lower tip');
  assert.equal(tiers.SHAPES[4].length, 5, 'Lemon uses a five-circle lens chain');
  assert.equal(tiers.SHAPES[5].length, 9, 'Banana uses nine circles along the crescent arc');
  assert.equal(tiers.SHAPES[9].length, 2, 'Pear uses two circles');
  assert.equal(tiers.SHAPES[10].length, 7, 'Pineapple uses a seven-circle rounded capsule');
  assert.equal(tiers.SHAPES[11].length, 7, 'Watermelon uses seven ellipse circles');
  assert.equal(tiers.SHAPES[12].length, 7, 'Dragon fruit uses seven oval circles');
  for (let i = 0; i < tiers.COUNT; i++) {
    const shape = tiers.SHAPES[i];
    if (shape.length === 1 && shape[0].x === 0 && shape[0].y === 0) {
      assert.equal(shape[0].r, tiers.LIST[i].r, 'centered single-circle fast path matches nominal radius');
    }
  }
});

test('mulberry32 sequence is pinned for replay stability', () => {
  const state = { rngState: rng.hashSeed('fruit-jumble') };
  assert.equal(state.rngState, 3520531362);
  assert.deepEqual([rng.next(state), rng.next(state), rng.next(state)], [
    0.19510081014595926,
    0.3562053523492068,
    0.8924193410202861
  ]);
});

test('hashSeed is deterministic and separates nearby seeds', () => {
  assert.equal(rng.hashSeed('seed-1'), rng.hashSeed('seed-1'));
  assert.notEqual(rng.hashSeed('seed-1'), rng.hashSeed('seed-2'));
  assert.equal(rng.hashSeed(42), 42);
  assert.equal(rng.hashSeed(0), 1);
  assert.notEqual(rng.hashSeed('42'), 42);
  for (const seed of ['', 'a', 'fruit-jumble', 'fruit-jumble-alt', '🍒', 0, 1, 2 ** 32 - 1, -5]) {
    const value = rng.hashSeed(seed);
    assert.ok(Number.isInteger(value) && value >= 1 && value <= 0xffffffff, `hash for ${String(seed)}`);
  }
});

test('next and int stay in range and repeat from equal states', () => {
  const a = { rngState: 123456 };
  const b = { rngState: 123456 };
  for (let i = 0; i < 200; i++) {
    const x = rng.next(a);
    assert.equal(x, rng.next(b));
    assert.ok(x >= 0 && x < 1);
  }
  const c = { rngState: 7 };
  for (let i = 0; i < 200; i++) {
    const n = rng.int(c, 5);
    assert.ok(Number.isInteger(n) && n >= 0 && n < 5);
  }
  assert.equal(rng.int(c, 0), 0);
});

test('pickWeighted honours weights and is deterministic', () => {
  const a = { rngState: 99 };
  const b = { rngState: 99 };
  const counts = [0, 0, 0, 0, 0];
  for (let i = 0; i < 5000; i++) {
    const pick = rng.pickWeighted(a, tiers.WEIGHTS);
    assert.equal(pick, rng.pickWeighted(b, tiers.WEIGHTS));
    assert.ok(pick >= 0 && pick < 5);
    counts[pick]++;
  }
  assert.ok(counts[0] > counts[1] && counts[1] > counts[2] && counts[2] > counts[3] && counts[3] > counts[4]);
  assert.equal(rng.pickWeighted({ rngState: 1 }, [0, 0, 1]), 2);
  assert.equal(rng.pickWeighted({ rngState: 0.999999 }, [1]), 0);
});
