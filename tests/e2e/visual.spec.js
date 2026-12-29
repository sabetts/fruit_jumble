import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  SCREENSHOT_DIR,
  openGame,
  openDebug,
  hideDebugPanel,
  startPlaying,
  snapshot,
  watchErrors,
  blockedRequests,
  expectNoHorizontalOverflow,
  playDemoBoard,
  waitFrames
} from './helpers.js';

mkdirSync(SCREENSHOT_DIR, { recursive: true });
const shot = (name) => path.join(SCREENSHOT_DIR, name);

async function expectTouchTarget(locator, min = 44) {
  const box = await locator.boundingBox();
  expect(box, 'element has a bounding box').not.toBeNull();
  if (box.width >= min - 0.5 && box.height >= min - 0.5) return;
  // Icon buttons draw compact chrome with a ::after pseudo-element expanding the hit area.
  // CSS absolute offsets resolve against the padding box, so subtract border widths too.
  const expanded = await locator.evaluate((el, target) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const ps = getComputedStyle(el, '::after');
    if (!ps || ps.content === 'none' || ps.display === 'none' || ps.pointerEvents === 'none') return false;
    const borderX = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    const borderY = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const width = r.width - borderX - (parseFloat(ps.left) || 0) - (parseFloat(ps.right) || 0);
    const height = r.height - borderY - (parseFloat(ps.top) || 0) - (parseFloat(ps.bottom) || 0);
    return width >= target - 0.5 && height >= target - 0.5;
  }, min);
  expect(expanded, `expanded hit area reaches ${min}x${min}`).toBe(true);
}

async function headerSpacing(page) {
  return page.evaluate(() => {
    const rect = (selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom, right: r.right };
    };
    const menu = rect('#btn-menu');
    const next = rect('.next-card');
    const stats = rect('.hud-stats');
    return {
      menu,
      next,
      stats,
      centerDelta: Math.abs(menu.y + menu.height / 2 - (next.y + next.height / 2)),
      gap: menu.x - next.right
    };
  });
}

function expectSameHeaderRow(header) {
  // Menu button sits on the same stats row as Score / Best / Next batch, clear of the batch card.
  expect(header.centerDelta).toBeLessThanOrEqual(1.5);
  expect(header.gap).toBeGreaterThanOrEqual(4);
  expect(header.menu.x).toBeGreaterThanOrEqual(header.next.right);
  expect(header.menu.y).toBeGreaterThanOrEqual(header.stats.y - 0.5);
  expect(header.menu.bottom).toBeLessThanOrEqual(header.stats.bottom + 0.5);
  expect(overlaps(header.menu, header.next)).toBe(false);
}

async function playfieldLayout(page) {
  return page.evaluate(() => {
    const box = document.getElementById('game').getBoundingClientRect();
    const { render, engine } = window.FruitJumble;
    const { W, H } = engine.WORLD;
    const margin = render.WORLD_BOTTOM_MARGIN;
    const availH = box.height - margin;
    const scale = Math.min(box.width / W, availH / H);
    const oy = box.top + (availH - H * scale) / 2;
    return {
      bottomGap: box.bottom - (oy + H * scale),
      topY: engine.WORLD.TOP_Y,
      rimY: engine.WORLD.RIM_Y
    };
  });
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

test.afterEach(async ({ page }) => {
  const blocked = blockedRequests(page);
  expect(blocked, 'requests blocked by the self-containment guard: ' + blocked.join(', ')).toEqual([]);
});

test('fruit art matches its collision silhouette', async ({ page }) => {
  const errors = watchErrors(page);
  await openGame(page, '?seed=visual');
  const result = await page.evaluate(() => {
    const { tiers, render, engine } = window.FruitJumble;
    const extents = [];
    const coverage = [];
    for (let i = 0; i < tiers.LIST.length; i++) {
      const def = tiers.LIST[i];
      const R = def.r;
      const ext = engine.tierExtents(i, 0);
      if (tiers.SHAPES[i].length > 1) {
        // Interior coverage check: the union of collision circles must closely match the
        // drawn body (not just its bounding box), excluding decorative tops above the body.
        const scale = 2;
        const size = Math.ceil(R * 3 * scale);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        render.drawFruit(ctx, i, size / 2, size / 2, R * scale, 0);
        const data = ctx.getImageData(0, 0, size, size).data;
        const circles = tiers.SHAPES[i].map((c) => ({ x: c.x * scale, y: c.y * scale, r: c.r * scale }));
        let art = 0;
        let outside = 0;
        let union = 0;
        let unionOut = 0;
        for (let y = 0; y < size; y += 2) {
          for (let x = 0; x < size; x += 2) {
            const dx = (x - size / 2) / scale;
            const dy = (y - size / 2) / scale;
            const inExtents = dx >= ext.minX && dx <= ext.maxX && dy >= ext.minY - 1e-6 && dy <= ext.maxY;
            const isArt = data[(y * size + x) * 4 + 3] > 16;
            let inUnion = false;
            for (const c of circles) {
              if ((x - size / 2 - c.x) ** 2 + (y - size / 2 - c.y) ** 2 <= c.r * c.r) {
                inUnion = true;
                break;
              }
            }
            if (isArt && inExtents) {
              art++;
              if (!inUnion) outside++;
            }
            if (inUnion) {
              union++;
              if (!isArt) unionOut++;
            }
          }
        }
        coverage.push({
          tier: def.name,
          artOutsidePct: (100 * outside) / Math.max(1, art),
          unionOutsidePct: (100 * unionOut) / Math.max(1, union)
        });
      }

      const scale = 3;
      const size = Math.ceil(R * 5 * scale);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      render.drawFruit(ctx, i, size / 2, size / 2, R * scale, 0);
      const data = ctx.getImageData(0, 0, size, size).data;
      let minX = size;
      let maxX = -1;
      let minY = size;
      let maxY = -1;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (data[(y * size + x) * 4 + 3] > 16) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      extents.push({
        tier: def.name,
        left: (size / 2 - minX) / scale / R,
        right: (maxX + 1 - size / 2) / scale / R,
        top: (size / 2 - minY) / scale / R,
        bottom: (maxY + 1 - size / 2) / scale / R,
        expectLeft: -ext.minX / R,
        expectRight: ext.maxX / R,
        expectBottom: ext.maxY / R
      });
    }
    return { extents, coverage };
  });
  for (const item of result.extents) {
    expect(item.left, `${item.tier} art left edge should match its collision silhouette`).toBeGreaterThanOrEqual(item.expectLeft * 0.96);
    expect(item.left, `${item.tier} art left edge should not protrude past its collision silhouette`).toBeLessThanOrEqual(item.expectLeft * 1.1);
    expect(item.right, `${item.tier} art right edge should match its collision silhouette`).toBeGreaterThanOrEqual(item.expectRight * 0.96);
    expect(item.right, `${item.tier} art right edge should not protrude past its collision silhouette`).toBeLessThanOrEqual(item.expectRight * 1.1);
    expect(item.bottom, `${item.tier} art bottom should match its collision silhouette`).toBeGreaterThanOrEqual(item.expectBottom * 0.96);
    expect(item.bottom, `${item.tier} art bottom should not protrude past its collision silhouette`).toBeLessThanOrEqual(item.expectBottom * 1.1);
    expect(item.top, `${item.tier} decorative top should fit cached sprite padding`).toBeLessThanOrEqual(1.3);
  }
  expect(result.coverage.length).toBe(7);
  for (const item of result.coverage) {
    expect(item.artOutsidePct, `${item.tier} body art outside its collision circles`).toBeLessThanOrEqual(10);
    expect(item.unionOutsidePct, `${item.tier} collision circles outside its body art`).toBeLessThanOrEqual(7);
  }
  expect(errors).toEqual([]);
});

test('the rot line is hidden during normal play and appears only during danger', async ({ page }) => {
  const errors = watchErrors(page);
  await openDebug(page, { seed: 'line-only-danger' });
  await hideDebugPanel(page);
  await startPlaying(page);
  const redPixels = async () => {
    const count = await page.evaluate(() => {
      const c = document.getElementById('game');
      const rect = c.getBoundingClientRect();
      const { render, engine } = window.FruitJumble;
      const { W, H, RIM_Y, LEFT, RIGHT } = engine.WORLD;
      const availH = rect.height - render.WORLD_BOTTOM_MARGIN;
      const scale = Math.min(rect.width / W, availH / H);
      const ox = (rect.width - W * scale) / 2;
      const oy = (availH - H * scale) / 2;
      const dprX = c.width / rect.width;
      const dprY = c.height / rect.height;
      const y = Math.round((oy + RIM_Y * scale) * dprY);
      const x0 = Math.round((ox + (LEFT + 12) * scale) * dprX);
      const x1 = Math.round((ox + (RIGHT - 12) * scale) * dprX);
      const row = c.getContext('2d').getImageData(x0, y - 2, x1 - x0, 5).data;
      let red = 0;
      for (let i = 0; i < row.length; i += 4) {
        const r = row[i];
        const g = row[i + 1];
        const b = row[i + 2];
        if (r > 220 && g < 110 && b < 100 && r - g > 110) red++;
      }
      return red;
    });
    return count;
  };
  expect(await redPixels(), 'no permanent red line across the crate in normal play').toBe(0);
  await page.evaluate(() => {
    const fj = window.__fruitJumble;
    fj.dangerDemo();
    fj.freeze(true);
  });
  await waitFrames(page, 2);
  expect(await redPixels(), 'the red danger line appears during the warning').toBeGreaterThan(20);
  await page.evaluate(() => window.__fruitJumble.setOverfill(0));
  await waitFrames(page, 2);
  expect(await redPixels(), 'line disappears when the danger timer clears').toBe(0);
  expect(errors).toEqual([]);
});

test.describe('390x844 phone screenshots', () => {
  test('start screen fits and looks right', async ({ page }) => {
    const errors = watchErrors(page);
    await openGame(page, '?seed=visual');
    await waitFrames(page, 2);
    const layout = await page.evaluate(() => {
      const card = document.getElementById('card-start').getBoundingClientRect();
      const overlay = document.getElementById('overlay');
      return {
        cardTop: card.top,
        cardBottom: card.bottom,
        viewportH: window.innerHeight,
        overlayScroll: overlay.scrollHeight,
        overlayClient: overlay.clientHeight,
        backgroundInert: document.getElementById('hud').inert && document.getElementById('game').inert
      };
    });
    expect(layout.cardTop).toBeGreaterThanOrEqual(0);
    expect(layout.cardBottom).toBeLessThanOrEqual(layout.viewportH);
    expect(layout.overlayScroll).toBeLessThanOrEqual(layout.overlayClient + 1);
    expect(layout.backgroundInert).toBe(true);
    const startGap = await page.evaluate(() => {
      const eyebrow = document.querySelector('.start-eyebrow');
      const range = document.createRange();
      range.selectNodeContents(eyebrow);
      const text = range.getBoundingClientRect();
      const sound = document.getElementById('btn-start-sound').getBoundingClientRect();
      return sound.left - text.right;
    });
    expect(startGap).toBeGreaterThanOrEqual(4);
    await expectTouchTarget(page.getByTestId('play'), 48);
    await expectTouchTarget(page.locator('#btn-start-sound'), 44);
    await expectTouchTarget(page.getByTestId('next-card'), 44);
    const header = await headerSpacing(page);
    expect(header.menu.width).toBeLessThanOrEqual(38);
    expectSameHeaderRow(header);
    await expectTouchTarget(page.locator('#btn-menu'), 44);
    // Sound and pause live in dialogs; no brand row or header actions remain.
    await expect(page.locator('#hud .brand, #hud .hud-top, #hud-actions, #btn-pause')).toHaveCount(0);
    await expect(page.locator('#hud #btn-sound')).toHaveCount(0);
    await expect(page.locator('#hud > *')).toHaveCount(1);
    await expect(page.locator('#hud > .hud-stats')).toHaveCount(1);
    await expect(page.locator('#card-menu #btn-sound')).toHaveCount(1);
    await expect(page.locator('#card-start')).toContainText('Tilt the crate');
    const board = await playfieldLayout(page);
    expect(board.bottomGap).toBeGreaterThanOrEqual(39);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: shot('phone-start.png'), animations: 'disabled' });
    expect(blockedRequests(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('gameplay, pause and game-over screens', async ({ page }) => {
    const errors = watchErrors(page);
    await openDebug(page, { seed: 'visual' });
    await hideDebugPanel(page);
    await startPlaying(page);
    await playDemoBoard(page);
    // The menu button is a compact 36px control whose hit area expands to 44px.
    const hitSlop = await page.evaluate(() =>
      ['btn-menu'].map((id) => {
        const el = document.getElementById(id);
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const points = [
          [cx, r.top - 2],
          [cx, r.bottom + 2],
          [r.left - 2, cy],
          [r.right + 2, cy]
        ];
        return points.every(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit === el || !!(hit && el.contains(hit));
        });
      })
    );
    expect(hitSlop).toEqual([true]);
    const snap = await snapshot(page);
    expect(snap.status).toBe('playing');
    expect(snap.score).toBeGreaterThan(10);
    expect(snap.merges).toBeGreaterThan(3);
    expect(snap.bodies.length).toBeGreaterThan(3);
    await expect(page.getByTestId('score')).toHaveText(String(snap.score));
    await expect(page.getByTestId('batch-num')).toHaveText('#1');
    await expect(page.locator('#debug-panel')).toBeHidden();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: shot('phone-play.png'), animations: 'disabled' });

    await page.locator('#btn-menu').click();
    await expect(page.locator('#card-menu')).toBeVisible();
    await expect(page.getByTestId('rot-legend')).toBeVisible();
    await expect(page.getByTestId('rot-legend')).toContainText('Rot line');
    await expect(page.getByTestId('boss-legend')).toBeVisible();
    await expect(page.getByTestId('boss-legend')).toContainText('Fuse fruit');
    await waitFrames(page, 2);
    await page.evaluate(() => Promise.all(Array.from(document.getElementById('card-menu').getAnimations()).map((a) => a.finished.catch(() => {}))));
    await expectTouchTarget(page.getByTestId('resume'), 48);
    await expectTouchTarget(page.getByTestId('restart'), 48);
    await expectTouchTarget(page.getByTestId('recenter'), 48);
    await expectTouchTarget(page.locator('#btn-sound'), 48);
    await page.screenshot({ path: shot('phone-menu.png'), animations: 'disabled' });

    await page.getByTestId('resume').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await page.evaluate(() => window.__fruitJumble.forceGameOver());
    await expect(page.locator('#card-over')).toBeVisible();
    await expect(page.locator('#new-best')).toBeVisible();
    await expect(page.getByTestId('over-score')).toHaveText(String(snap.score));
    await expect(page.getByTestId('over-batches')).toHaveText('1');
    await expect(page.getByTestId('over-time')).toHaveText(/^\d+:\d{2}$/);
    await expectTouchTarget(page.getByTestId('again'), 48);
    await page.evaluate(() => Promise.all(Array.from(document.getElementById('card-over').getAnimations()).map((a) => a.finished.catch(() => {}))));
    await expectTouchTarget(page.locator('#btn-over-sound'), 44);
    await waitFrames(page, 2);
    await page.screenshot({ path: shot('phone-over.png'), animations: 'disabled' });
    expect(blockedRequests(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('boss wave banner and fuse fruit screenshot', async ({ page }) => {
    const errors = watchErrors(page);
    await openDebug(page, { seed: 'visual-boss' });
    await hideDebugPanel(page);
    await startPlaying(page);
    await page.evaluate(() => {
      const fj = window.__fruitJumble;
      fj.freeze(true);
      fj.setTilt(0, 0);
      fj.clearSpawns();
      for (let i = 0; i < 4; i++) fj.nextBatch();
      fj.step(0.45);
    });
    await waitFrames(page, 2);
    const snap = await snapshot(page);
    expect(snap.status).toBe('playing');
    expect(snap.bossActive).toBe(true);
    expect(snap.bodies.filter((b) => b.boss).length).toBe(2);
    await expect(page.locator('#boss')).toBeVisible();
    await expect(page.locator('#boss .boss-label')).toHaveText('Boss wave!');
    await expect(page.locator('#boss-left')).toHaveText('2');
    await expect(page.locator('#boss .boss-hint')).toHaveText('Touch two fuse fruit together to blow them up!');
    await expect(page.getByTestId('next-label')).toHaveText('Boss');
    await expect(page.getByTestId('batch-num')).toHaveText('2 left');
    const geometry = await page.evaluate(() => {
      const pill = document.getElementById('boss').getBoundingClientRect();
      const stage = document.getElementById('stage').getBoundingClientRect();
      return {
        withinStage: pill.top >= stage.top && pill.bottom <= stage.bottom && pill.left >= stage.left && pill.right <= stage.right,
        clipped: document.getElementById('boss').scrollWidth > document.getElementById('boss').clientWidth + 1
      };
    });
    expect(geometry.withinStage).toBe(true);
    expect(geometry.clipped).toBe(false);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: shot('phone-boss.png'), animations: 'disabled' });
    expect(errors).toEqual([]);
  });

  test('danger warning screenshot before the real game over', async ({ page }) => {
    const errors = watchErrors(page);
    await openDebug(page, { seed: 'visual-danger' });
    await hideDebugPanel(page);
    await startPlaying(page);
    // Freeze after the demo so the screenshot/assertions cannot race the real 2.5 s timer;
    // the real timer is resumed below and separately covered by the gameplay spec.
    await page.evaluate(() => {
      const fj = window.__fruitJumble;
      fj.freeze(false);
      fj.dangerDemo();
      fj.freeze(true);
    });
    await expect(page.locator('#danger')).toBeVisible();
    await expect(page.locator('#danger .danger-label')).toHaveText('Clear the line!');
    await waitFrames(page, 1);
    const snap = await snapshot(page);
    expect(snap.status).toBe('playing');
    expect(snap.frozen).toBe(true);
    expect(snap.overfillTimer).toBeGreaterThan(0.2);
    expect(snap.overfillRemaining).toBeGreaterThan(2.2);
    await page.screenshot({ path: shot('phone-danger.png'), animations: 'disabled' });
    await page.evaluate(() => window.__fruitJumble.freeze(false));
    await expect(page.locator('#overlay')).toHaveAttribute('data-screen', 'over', { timeout: 6000 });
    expect(blockedRequests(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
});

test.describe('320x568 small phone layout', () => {
  test.use({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });

  test('start card, menu, HUD and played board fit without scrolling or clipping', async ({ page }) => {
    const errors = watchErrors(page);
    await openGame(page, '?seed=visual');
    await waitFrames(page, 2);
    let layout = await page.evaluate(() => {
      const card = document.getElementById('card-start').getBoundingClientRect();
      const overlay = document.getElementById('overlay');
      const play = document.getElementById('btn-play').getBoundingClientRect();
      return {
        cardTop: card.top,
        cardBottom: card.bottom,
        viewportH: window.innerHeight,
        overlayScroll: overlay.scrollHeight,
        overlayClient: overlay.clientHeight,
        playHeight: play.height
      };
    });
    expect(layout.cardTop).toBeGreaterThanOrEqual(0);
    expect(layout.cardBottom).toBeLessThanOrEqual(layout.viewportH);
    expect(layout.overlayScroll).toBeLessThanOrEqual(layout.overlayClient + 1);
    expect(layout.playHeight).toBeGreaterThanOrEqual(44);
    const startGap = await page.evaluate(() => {
      const eyebrow = document.querySelector('.start-eyebrow');
      const range = document.createRange();
      range.selectNodeContents(eyebrow);
      const text = range.getBoundingClientRect();
      const sound = document.getElementById('btn-start-sound').getBoundingClientRect();
      return sound.left - text.right;
    });
    expect(startGap).toBeGreaterThanOrEqual(4);
    await expectNoHorizontalOverflow(page);
    const header = await headerSpacing(page);
    expect(header.menu.width).toBeLessThanOrEqual(38);
    expectSameHeaderRow(header);
    await expectTouchTarget(page.locator('#btn-menu'), 44);
    await expectTouchTarget(page.getByTestId('next-card'), 44);
    const hitGap = await page.evaluate(() => {
      const next = document.getElementById('next-card').getBoundingClientRect();
      const menu = document.getElementById('btn-menu');
      const r = menu.getBoundingClientRect();
      const cs = getComputedStyle(menu);
      const ps = getComputedStyle(menu, '::after');
      const borderL = parseFloat(cs.borderLeftWidth) || 0;
      const hitLeft = r.left + borderL + (parseFloat(ps.left) || 0);
      return hitLeft - next.right;
    });
    expect(hitGap).toBeGreaterThanOrEqual(2);
    const board = await playfieldLayout(page);
    expect(board.bottomGap).toBeGreaterThanOrEqual(39);
    await page.screenshot({ path: shot('small-start.png'), animations: 'disabled' });

    await openDebug(page, { seed: 'visual-small' });
    await hideDebugPanel(page);
    await startPlaying(page);
    // Countdown and batch badge must fit without truncation at 320px.
    const nextFit = await page.evaluate(() => {
      const el = document.getElementById('next-name');
      const badge = document.getElementById('batch-num');
      const score = document.getElementById('score');
      const labels = Array.from(document.querySelectorAll('.stat-label')).map((node) => ({
        text: node.textContent,
        scroll: node.scrollWidth,
        client: node.clientWidth
      }));
      const original = score.textContent;
      score.textContent = '123456';
      const sixDigit = { scroll: score.scrollWidth, client: score.clientWidth };
      score.textContent = original;
      return {
        nameScroll: el.scrollWidth,
        nameClient: el.clientWidth,
        badgeText: badge.textContent,
        badgeScroll: document.querySelector('.batch-badge').scrollWidth,
        badgeClient: document.querySelector('.batch-badge').clientWidth,
        nextText: el.textContent,
        labels,
        sixDigit
      };
    });
    expect(nextFit.nameScroll).toBeLessThanOrEqual(nextFit.nameClient);
    expect(nextFit.nextText).toMatch(/^\d+\.\ds$/);
    expect(nextFit.badgeText).toBe('#1');
    expect(nextFit.badgeScroll).toBeLessThanOrEqual(nextFit.badgeClient);
    expect(nextFit.sixDigit.scroll).toBeLessThanOrEqual(nextFit.sixDigit.client);
    for (const label of nextFit.labels) {
      expect(label.scroll, `HUD label "${label.text}" fits at 320px`).toBeLessThanOrEqual(label.client);
    }
    await page.locator('#btn-menu').click();
    await expect(page.locator('#card-menu')).toBeVisible();
    await waitFrames(page, 2);
    await page.evaluate(() => Promise.all(Array.from(document.getElementById('card-menu').getAnimations()).map((a) => a.finished.catch(() => {}))));
    const menuFit = await page.evaluate(() => {
      const card = document.getElementById('card-menu').getBoundingClientRect();
      const overlay = document.getElementById('overlay');
      return {
        cardTop: card.top,
        cardBottom: card.bottom,
        viewportH: window.innerHeight,
        overlayScroll: overlay.scrollHeight,
        overlayClient: overlay.clientHeight
      };
    });
    expect(menuFit.cardTop).toBeGreaterThanOrEqual(0);
    expect(menuFit.cardBottom).toBeLessThanOrEqual(menuFit.viewportH);
    expect(menuFit.overlayScroll).toBeLessThanOrEqual(menuFit.overlayClient + 1);
    await expectTouchTarget(page.getByTestId('resume'), 48);
    await expectTouchTarget(page.getByTestId('restart'), 48);
    await expectTouchTarget(page.getByTestId('recenter'), 48);
    await expectTouchTarget(page.locator('#btn-sound'), 48);
    await page.screenshot({ path: shot('small-menu.png'), animations: 'disabled' });
    await page.getByTestId('resume').click();
    await expect(page.locator('#overlay')).toBeHidden();
    const hintClear = await page.evaluate(() => {
      const hint = document.getElementById('hint').getBoundingClientRect();
      const c = document.getElementById('game').getBoundingClientRect();
      const { render, engine } = window.FruitJumble;
      const { W, H } = engine.WORLD;
      const availH = c.height - render.WORLD_BOTTOM_MARGIN;
      const scale = Math.min(c.width / W, availH / H);
      const oy = c.top + (availH - H * scale) / 2;
      const beamBottom = oy + (engine.WORLD.FLOOR_Y + 28) * scale;
      return { hintTop: hint.top, beamBottom };
    });
    expect(hintClear.hintTop).toBeGreaterThanOrEqual(hintClear.beamBottom + 4);
    await playDemoBoard(page);
    expect((await snapshot(page)).status).toBe('playing');
    const dumpLabelFit = await page.evaluate(() => {
      const label = document.getElementById('next-label');
      return {
        text: label.textContent,
        scroll: label.scrollWidth,
        client: label.clientWidth,
        actionable: document.getElementById('next-card').classList.contains('is-actionable')
      };
    });
    expect(dumpLabelFit.actionable).toBe(true);
    expect(dumpLabelFit.text).toBe('Dump early');
    expect(dumpLabelFit.scroll, 'Dump early fits at 320px without ellipsis').toBeLessThanOrEqual(dumpLabelFit.client);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: shot('small-play.png'), animations: 'disabled' });
    expect(blockedRequests(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('danger pill stays readable and the debug panel leaves Play clear with a clickable Hide', async ({ page }) => {
    await openDebug(page, { seed: 'small-danger' });
    await expect(page.locator('#debug-panel')).toBeVisible();
    await waitFrames(page, 1);
    const panel = await page.locator('#debug-panel').boundingBox();
    const play = await page.getByTestId('play').boundingBox();
    const hide = await page.getByRole('button', { name: /Hide/ }).boundingBox();
    expect(panel).not.toBeNull();
    expect(play).not.toBeNull();
    expect(hide).not.toBeNull();
    expect(overlaps(panel, play)).toBe(false);
    expect(overlaps(panel, hide)).toBe(true);
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: /Hide/ }).click();
    await expect(page.locator('#debug-panel')).toBeHidden();
    await page.getByTestId('play').click();
    await expect(page.locator('#overlay')).toBeHidden();

    await page.evaluate(() => {
      const fj = window.__fruitJumble;
      fj.dangerDemo();
      fj.freeze(true);
    });
    await expect(page.locator('#danger')).toBeVisible();
    const geometry = await page.evaluate(() => {
      const pill = document.getElementById('danger').getBoundingClientRect();
      const stage = document.getElementById('stage').getBoundingClientRect();
      const el = document.getElementById('danger');
      return {
        withinStage: pill.top >= stage.top && pill.bottom <= stage.bottom && pill.left >= stage.left && pill.right <= stage.right,
        clipped: el.scrollWidth > el.clientWidth + 1,
        label: document.querySelector('#danger .danger-label').textContent
      };
    });
    expect(geometry.withinStage).toBe(true);
    expect(geometry.clipped).toBe(false);
    expect(geometry.label).toBe('Clear the line!');
    await expectNoHorizontalOverflow(page);
  });
});

test.describe('1280x800 desktop layout', () => {
  test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, hasTouch: false, isMobile: false });

  test('start screen and played board are centered, framed, overflow-free and show keyboard hints', async ({ page }) => {
    const errors = watchErrors(page);
    await openGame(page, '?seed=visual');
    await waitFrames(page, 2);
    const app = await page.locator('#app').boundingBox();
    expect(app).not.toBeNull();
    expect(app.width).toBeLessThanOrEqual(430.5);
    expect(app.x).toBeGreaterThan(100);
    expect(app.x + app.width / 2).toBeCloseTo(640, 0);
    expect(app.y).toBeGreaterThanOrEqual(0);
    expect(app.y + app.height).toBeLessThanOrEqual(800);
    await expectNoHorizontalOverflow(page);
    await expect(page.locator('.card-note .kbd-note').first()).toBeVisible();
    await expect(page.locator('.card-note .touch-note').first()).toBeHidden();
    await page.screenshot({ path: shot('desktop-start.png'), animations: 'disabled' });

    await openDebug(page, { seed: 'visual-desktop' });
    await hideDebugPanel(page);
    await startPlaying(page);
    await playDemoBoard(page);
    expect((await snapshot(page)).status).toBe('playing');
    await expect(page.locator('#hint .kbd-note')).toBeVisible();
    await expect(page.locator('#hint .touch-note')).toBeHidden();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: shot('desktop-play.png'), animations: 'disabled' });
    expect(blockedRequests(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
});
