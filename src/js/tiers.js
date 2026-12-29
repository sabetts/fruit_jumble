(function (global) {
  'use strict';

  const FJ = (global.FruitJumble = global.FruitJumble || {});

  /**
   * Static fruit ladder, smallest to largest.
   * `r` is the nominal collision radius in world units; `weight` is the relative chance of
   * being thrown in with a batch (0 means the tier is merge-only).
   * MERGE_POINTS[t] is awarded when a merge produces tier t.
   */
  const LIST = Object.freeze([
    { id: 'cherry', name: 'Cherry', r: 14, weight: 34, color: '#da3940', dark: '#961d2c', light: '#ff7b70' },
    { id: 'strawberry', name: 'Strawberry', r: 19, weight: 26, color: '#ee4c4f', dark: '#a2233a', light: '#ff9088' },
    { id: 'grape', name: 'Grape', r: 25, weight: 19, color: '#8156c9', dark: '#4b2d86', light: '#b996f4' },
    { id: 'lime', name: 'Lime', r: 32, weight: 13, color: '#7dbb3f', dark: '#3e7a2a', light: '#c6e86e' },
    { id: 'lemon', name: 'Lemon', r: 40, weight: 8, color: '#f6c42f', dark: '#b17915', light: '#ffe982' },
    { id: 'banana', name: 'Banana', r: 48, weight: 0, color: '#f7d84a', dark: '#b58a1f', light: '#fff4a6' },
    { id: 'peach', name: 'Peach', r: 57, weight: 0, color: '#ff9b78', dark: '#c25a4e', light: '#ffd2b2' },
    { id: 'orange', name: 'Orange', r: 67, weight: 0, color: '#f58a2c', dark: '#b15612', light: '#ffc25d' },
    { id: 'apple', name: 'Apple', r: 78, weight: 0, color: '#d83b3d', dark: '#8c1e2a', light: '#ff7e70' },
    { id: 'pear', name: 'Pear', r: 90, weight: 0, color: '#b8cc4a', dark: '#72852b', light: '#e5f08c' },
    { id: 'pineapple', name: 'Pineapple', r: 102, weight: 0, color: '#e8b33c', dark: '#996717', light: '#ffe08b' },
    { id: 'watermelon', name: 'Watermelon', r: 115, weight: 0, color: '#3f9b55', dark: '#1d6137', light: '#87d478' },
    { id: 'dragonfruit', name: 'Dragon fruit', r: 124, weight: 0, color: '#e6437f', dark: '#9c1c50', light: '#ff9bc4' }
  ]);

  // Collision silhouettes: each tier is approximated by a union of circles (in world units)
  // whose extents match the drawn fruit body. Offsets rotate with the body angle.
  const SHAPES = Object.freeze(
    LIST.map((t) => {
      const R = t.r;
      let circles;
      if (t.id === 'strawberry') {
        // Heart-berry silhouette: two wide upper shoulders and a narrower lower tip.
        // Extents are ±0.94R wide and -0.80R..+0.88R tall; the leafy cap is decorative.
        circles = [
          { x: -R * 0.3, y: -R * 0.16, r: R * 0.64 },
          { x: R * 0.3, y: -R * 0.16, r: R * 0.64 },
          { x: 0, y: R * 0.4, r: R * 0.48 }
        ];
      } else if (t.id === 'lemon') {
        // Lens (intersection of two overlapping circles), approximated by a five-circle
        // chain: half-width 0.88R, half-height 0.60R.
        circles = [
          { x: -R * 0.7, y: 0, r: R * 0.18 },
          { x: -R * 0.4, y: 0, r: R * 0.48 },
          { x: 0, y: 0, r: R * 0.6 },
          { x: R * 0.4, y: 0, r: R * 0.48 },
          { x: R * 0.7, y: 0, r: R * 0.18 }
        ];
      } else if (t.id === 'banana') {
        // Big curved crescent approximated by nine circles along a smile-shaped arc.
        // Extents are ±1.21R wide and -0.53R..+0.70R tall: the hollow above the inner
        // curve stays mostly open so neighbouring fruit can nest into the curve.
        circles = [
          { x: 0, y: R * 0.385, r: R * 0.314 },
          { x: -R * 0.302, y: R * 0.358, r: R * 0.311 },
          { x: R * 0.302, y: R * 0.358, r: R * 0.311 },
          { x: -R * 0.634, y: R * 0.214, r: R * 0.26 },
          { x: R * 0.634, y: R * 0.214, r: R * 0.26 },
          { x: -R * 0.91, y: -R * 0.055, r: R * 0.197 },
          { x: R * 0.91, y: -R * 0.055, r: R * 0.197 },
          { x: -R * 1.083, y: -R * 0.403, r: R * 0.127 },
          { x: R * 1.083, y: -R * 0.403, r: R * 0.127 }
        ];
      } else if (t.id === 'pear') {
        circles = [
          { x: 0, y: -R * 0.4, r: R * 0.52 },
          { x: 0, y: R * 0.24, r: R * 0.73 }
        ];
      } else if (t.id === 'pineapple') {
        // Tall blockish rounded rectangle: one center circle plus three circles along the
        // flat top edge and three along the bottom edge reproduce the 0.28R corner arcs and
        // capsule body (half-width 0.58R, half-height 0.82R). Crown is decorative.
        circles = [
          { x: 0, y: -R * 0.54, r: R * 0.28 },
          { x: -R * 0.3, y: -R * 0.54, r: R * 0.28 },
          { x: R * 0.3, y: -R * 0.54, r: R * 0.28 },
          { x: 0, y: 0, r: R * 0.58 },
          { x: 0, y: R * 0.54, r: R * 0.28 },
          { x: -R * 0.3, y: R * 0.54, r: R * 0.28 },
          { x: R * 0.3, y: R * 0.54, r: R * 0.28 }
        ];
      } else if (t.id === 'watermelon') {
        // Wide ellipse: half-width 1.14R, half-height 0.84R, with four diagonal filler
        // circles so the shoulder curves match the drawn ellipse.
        circles = [
          { x: -R * 0.52, y: 0, r: R * 0.62 },
          { x: 0, y: 0, r: R * 0.84 },
          { x: R * 0.52, y: 0, r: R * 0.62 },
          { x: -R * 0.5, y: -R * 0.47, r: R * 0.3 },
          { x: -R * 0.5, y: R * 0.47, r: R * 0.3 },
          { x: R * 0.5, y: -R * 0.47, r: R * 0.3 },
          { x: R * 0.5, y: R * 0.47, r: R * 0.3 }
        ];
      } else if (t.id === 'dragonfruit') {
        // Upright oval: half-width 0.80R, half-height 0.92R, with four small diagonal
        // circles matching the ellipse body. Leafy scales are decorative.
        circles = [
          { x: 0, y: -R * 0.3, r: R * 0.62 },
          { x: 0, y: 0, r: R * 0.8 },
          { x: 0, y: R * 0.3, r: R * 0.62 },
          { x: -R * 0.4, y: -R * 0.48, r: R * 0.3 },
          { x: -R * 0.4, y: R * 0.48, r: R * 0.3 },
          { x: R * 0.4, y: -R * 0.48, r: R * 0.3 },
          { x: R * 0.4, y: R * 0.48, r: R * 0.3 }
        ];
      } else {
        circles = [{ x: 0, y: 0, r: R }];
      }
      return Object.freeze(circles.map((c) => Object.freeze(c)));
    })
  );

  const MERGE_POINTS = Object.freeze(LIST.map((_, tier) => (tier === 0 ? 0 : (tier * (tier + 1)) / 2)));

  FJ.tiers = Object.freeze({
    LIST,
    SHAPES,
    COUNT: LIST.length,
    MAX_TIER: LIST.length - 1,
    DROPPABLE_COUNT: LIST.filter((t) => t.weight > 0).length,
    MERGE_POINTS,
    WEIGHTS: Object.freeze(LIST.filter((t) => t.weight > 0).map((t) => t.weight)),
    get(tier) {
      return LIST[tier];
    },
    pointsFor(tier) {
      return MERGE_POINTS[tier] || 0;
    }
  });
})(globalThis);
