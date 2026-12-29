import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const GAME_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;
export const SCREENSHOT_DIR = path.join(ROOT, 'test-results/screenshots');

// Every page opened by these helpers gets a request guard: only the game document itself
// (with any query string) plus data:/blob: URLs are allowed. Anything else is aborted and recorded,
// so a stray relative file asset or external request fails the self-containment assertions.
const guardedPages = new WeakSet();
const blockedByPage = new WeakMap();

export async function guardRequests(page) {
  if (!guardedPages.has(page)) {
    guardedPages.add(page);
    const blocked = [];
    blockedByPage.set(page, blocked);
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url === GAME_URL || url.startsWith(GAME_URL + '?') || url.startsWith(GAME_URL + '#')) return route.continue();
      if (url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
      blocked.push(url);
      return route.abort();
    });
  }
  return blockedByPage.get(page);
}

export function blockedRequests(page) {
  return blockedByPage.get(page) || [];
}

export async function openGame(page, query = '') {
  await guardRequests(page);
  await page.goto(GAME_URL + query, { waitUntil: 'load' });
}

export async function openDebug(page, { seed = 'e2e', extra = '' } = {}) {
  await guardRequests(page);
  await page.goto(`${GAME_URL}?debug=1&seed=${encodeURIComponent(seed)}${extra}`, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__fruitJumble);
}

export async function waitFrames(page, count = 2) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let seen = 0;
        const step = () => {
          seen++;
          if (seen >= n) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count
  );
}

export async function hideDebugPanel(page) {
  const panel = page.locator('#debug-panel');
  if (await panel.isVisible()) {
    await page.keyboard.press('Backquote');
    await expect(panel).toBeHidden();
  }
}

export async function startPlaying(page) {
  await page.getByTestId('play').click();
  await expect(page.locator('#overlay')).toBeHidden();
  await expect.poll(async () => (await snapshot(page)).status).toBe('playing');
}

export async function snapshot(page) {
  return page.evaluate(() => window.__fruitJumble.snapshot());
}

export async function debugStep(page, seconds) {
  return page.evaluate((s) => window.__fruitJumble.step(s), seconds);
}

export async function worldToClient(page, worldX, worldY, world) {
  const box = await page.locator('#game').boundingBox();
  if (!box) throw new Error('game canvas is not visible');
  if (!world) {
    world = await page.evaluate(() => ({ W: window.FruitJumble.engine.WORLD.W, H: window.FruitJumble.engine.WORLD.H }));
  }
  const bottomMargin = await page.evaluate(() => window.FruitJumble.render.WORLD_BOTTOM_MARGIN);
  const availH = box.height - bottomMargin;
  const scale = Math.min(box.width / world.W, availH / world.H);
  const ox = box.x + (box.width - world.W * scale) / 2;
  const oy = box.y + (availH - world.H * scale) / 2;
  return { x: ox + worldX * scale, y: oy + worldY * scale };
}

/** Press near the middle of the playfield, drag by (dx, dy) CSS px, optionally release later. */
export async function dragTilt(page, dx, dy, { steps = 6, release = true, yFraction = 0.42 } = {}) {
  const box = await page.locator('#game').boundingBox();
  if (!box) throw new Error('game canvas is not visible');
  const sx = box.x + box.width * 0.5;
  const sy = box.y + box.height * yFraction;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + dx, sy + dy, { steps });
  if (release) await page.mouse.up();
}

/** Real CDP touch drag from the middle of the playfield by (dx, dy) CSS px. */
export async function touchDragTilt(page, dx, dy, { steps = 6, release = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const box = await page.locator('#game').boundingBox();
  if (!box) throw new Error('game canvas is not visible');
  const sx = box.x + box.width * 0.5;
  const sy = box.y + box.height * 0.42;
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: sx, y: sy, id: 1, radiusX: 6, radiusY: 6, force: 1 }]
  });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: sx + dx * t, y: sy + dy * t, id: 1, radiusX: 6, radiusY: 6, force: 1 }]
    });
  }
  if (release) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Build a deterministic, attractive mid-game board with real merges via the debug hook. */
export async function playDemoBoard(page) {
  await page.evaluate(() => {
    const si = window.__fruitJumble;
    si.clearSpawns();
    const { WORLD } = window.FruitJumble.engine;
    const floor = WORLD.FLOOR_Y;
    // Two lime pairs merge into lemons (+6 each ... two merges), two cherry pairs into strawberries.
    si.addFruit(3, 76, floor - 32);
    si.addFruit(3, 140, floor - 32);
    si.addFruit(3, 250, floor - 32);
    si.addFruit(3, 314, floor - 32);
    si.addFruit(0, 177, floor - 14);
    si.addFruit(0, 205, floor - 14);
    si.addFruit(0, 350, floor - 14);
    si.addFruit(0, 378, floor - 14);
    si.step(0.45);
    // A few bigger fruit tumbling in above the merged pile for colour and scale.
    si.addFruit(5, 118, floor - 310);
    si.addFruit(7, 332, floor - 340);
    si.addFruit(2, 224, floor - 150);
    si.step(0.9);
  });
  await waitFrames(page, 2);
}

export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  return errors;
}

export async function expectNoHorizontalOverflow(page) {
  const metrics = await page.evaluate(() => ({
    docScroll: document.documentElement.scrollWidth,
    docClient: document.documentElement.clientWidth,
    bodyScroll: document.body.scrollWidth,
    bodyClient: document.body.clientWidth
  }));
  expect(metrics.docScroll, 'document has no horizontal overflow').toBeLessThanOrEqual(metrics.docClient);
  expect(metrics.bodyScroll, 'body has no horizontal overflow').toBeLessThanOrEqual(metrics.bodyClient);
}
