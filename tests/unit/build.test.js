import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildHtml,
  JS_ORDER,
  validateTemplateHtml,
  validateCss,
  validateJsSource,
  validateOutputHtml,
  extractTemplateTags,
  checkModuleManifest
} from '../../tools/build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('committed index.html is exactly what the build produces', async () => {
  const built = await buildHtml();
  const committed = await readFile(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(committed, built, 'index.html is stale; run `npm run build` and commit it');
});

test('the build is deterministic and includes every source module in order', async () => {
  const a = await buildHtml();
  const b = await buildHtml();
  assert.equal(a, b);
  let last = -1;
  for (const file of JS_ORDER) {
    const marker = `/* ---------- ${file} ---------- */`;
    const at = a.indexOf(marker);
    assert.ok(at > last, `${file} appears once and in order`);
    last = at;
  }
  assert.deepEqual(JS_ORDER, ['tiers.js', 'rng.js', 'engine.js', 'fx.js', 'audio.js', 'render.js', 'debug.js', 'main.js']);
});

test('the compiled file is self-contained and makes no external subresource references', async () => {
  const html = await buildHtml();
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<style>[\s\S]+<\/style>/);
  assert.match(html, /<script>[\s\S]+<\/script>/);
  assert.equal((html.match(/<script\b/g) || []).length, 1, 'exactly one inline script');
  assert.equal((html.match(/<link\b[^>]*rel=["']stylesheet/gi) || []).length, 0, 'no external stylesheet');
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(html, /@import\s+/i);
  assert.doesNotMatch(html, /\b(?:src|href)\s*=\s*["'](?:https?:)?\/\//i);
  assert.doesNotMatch(html, /url\(\s*["']?(?:https?:)?\/\//i);
  // The only absolute URL left is the SVG XML namespace inside the inline data-URI favicon.
  const absolute = html.match(/https?:\/\/[^\s"'<>]+/g) || [];
  assert.deepEqual(absolute, ['http://www.w3.org/2000/svg']);
  // No unresolved markers and no accidental runtime page-loading APIs.
  assert.doesNotMatch(html, /INLINE_[A-Z_]+/);
  assert.doesNotMatch(html, /\bfetch\s*\(/);
  assert.doesNotMatch(html, /\bXMLHttpRequest\b/);
  assert.doesNotMatch(html, /\bWebSocket\b/);
  assert.ok(Buffer.byteLength(html) < 200 * 1024, 'keep the single-file payload under 200 KB');
});

test('build validators reject external and relative subresources', () => {
  const badTemplates = [
    '<script src="app.js"></script>',
    '<script src=app.js></script>',
    "<script src='https://cdn.example/x.js'></script>",
    '<img src="fruit.png">',
    '<img src=fruit.png>',
    '<link rel="stylesheet" href="theme.css">',
    '<link rel="stylesheet" href=theme.css>',
    '<link rel="icon" href="favicon.ico">',
    '<object data="movie.swf"></object>',
    '<audio src="pop.mp3"></audio>',
    '<video poster="thumb.jpg"></video>',
    '<iframe src="frame.html"></iframe>',
    '<div style="background:url(fruit.png)"></div>',
    '<img srcset="a.png 1x, b.png 2x">',
    '<style>body { background: url(fruit.png); }</style>',
    '<script>fetch("/api")</script>',
    '<meta http-equiv="refresh" content="0;url=https://evil.test">',
    '<meta http-equiv=refresh content="0">',
    '<img alt="a > b" src="fruit.png">',
    '<a title="x > y" href="https://evil.test">x</a>',
    '<div title="a > b" style="background:url(fruit.png)"></div>'
  ];
  for (const bad of badTemplates) {
    assert.throws(() => validateTemplateHtml('<html><body>' + bad + '</body></html>'), /build:/, bad);
  }
  assert.doesNotThrow(() => validateTemplateHtml('<link rel="icon" href="data:image/svg+xml,%3Csvg%3E"><a href="#help">help</a>'));

  assert.throws(() => validateCss('body { background: url(fruit.png); }'), /CSS must not load external/);
  assert.throws(() => validateCss("body { background: url('https://cdn.example/a.png'); }"), /CSS must not load external/);
  assert.throws(() => validateCss('@import "theme.css";'), /@import/);
  assert.throws(() => validateCss('body { background: image-set("fruit.png" 1x); }'), /image-set/);
  assert.throws(() => validateCss('body { content: "</style>"; }'), /<\/style>/);
  assert.doesNotThrow(() => validateCss('body { background: url(data:image/png;base64,AAAA); }'));

  // Quoted '>' characters must not let tag attributes escape the scanner.
  const tags = extractTemplateTags('<img alt="a > b" src="fruit.png"><a href="#ok">ok</a>');
  assert.equal(tags.length, 2);
  assert.match(tags[0], /src="fruit\.png"/);

  assert.throws(() => validateOutputHtml('<!-- INLINE_SCRIPTS -->'), /unresolved inline marker/);
  assert.throws(() => validateOutputHtml('<p>https://cdn.example/x.js</p>'), /external URL/);
  assert.doesNotThrow(() => validateOutputHtml('<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
});

test('build validators reject network/loading APIs and external URLs in JS', () => {
  const badSnippets = [
    "fetch('/api')",
    'new XMLHttpRequest()',
    "new WebSocket('ws://example.test')",
    "new EventSource('/events')",
    "navigator.sendBeacon('/collect', 'x')",
    "import('/lazy.js')",
    'new Image()',
    'navigator.serviceWorker.register("/sw.js")',
    "const u = 'https://cdn.example/library.js';",
    "const u = '//cdn.example/library.js';",
    "const u = '//cdn.example.com';",
    "const u = '//cdn.example.com:8080';",
    "document.createElement('img').src = 'foo.png';",
    "document.createElement('script');",
    "el.setAttribute('src', 'foo.png');",
    "el.setAttribute('href', 'foo.css');",
    "const x = '</script>';"
  ];
  for (const bad of badSnippets) {
    assert.throws(() => validateJsSource('bad.js', bad), /build:/, bad);
  }
  assert.doesNotThrow(() => validateJsSource('ok.js', "const message = 'inline only';\n"));
  assert.doesNotThrow(() => validateJsSource('ns.js', "const ns = 'http://www.w3.org/2000/svg';"));
  assert.doesNotThrow(() =>
    validateJsSource(
      'dom.js',
      "const c = document.createElement('canvas'); const b = document.createElement('button'); el.setAttribute('aria-label', 'ok');"
    )
  );
});

test('module manifest must list every src/js file exactly once', () => {
  assert.equal(checkModuleManifest([...JS_ORDER, 'README.md']), true);
  assert.throws(() => checkModuleManifest([...JS_ORDER, 'extra.js']), /not in JS_ORDER: extra\.js/);
  assert.throws(() => checkModuleManifest(JS_ORDER.slice(0, -1)), /missing from src\/js: main\.js/);
  assert.throws(() => checkModuleManifest([...JS_ORDER, 'engine.js']), /duplicated in JS_ORDER: engine\.js/);
});

test('debug hooks are documented and gated behind ?debug=1', async () => {
  const main = await readFile(path.join(ROOT, 'src/js/main.js'), 'utf8');
  const debug = await readFile(path.join(ROOT, 'src/js/debug.js'), 'utf8');
  assert.ok(main.includes("params.get('debug') === '1'"));
  assert.ok(main.includes('if (debugMode) {'));
  assert.ok(debug.includes('global.__fruitJumble = hook'));
  const html = await buildHtml();
  // The hook is only assigned inside debug.init(), which main calls only when ?debug=1.
  assert.ok(html.includes('global.__fruitJumble = hook'));
  assert.ok(html.includes('if (debugMode) {'));
});
