/**
 * Compile Fruit Jumble's source into a single self-contained index.html.
 *
 * Sources are plain browser-safe scripts registered on globalThis.FruitJumble, so the build
 * is deliberately boring: read the template, inline the CSS, concatenate the scripts in
 * the explicit order below, and validate that nothing external or unresolved remains.
 *
 * Usage:
 *   node tools/build.mjs           write index.html
 *   node tools/build.mjs --check   exit non-zero if index.html is missing or stale
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'index.html');

/** Explicit load order. Every file is an IIFE that attaches to globalThis.FruitJumble. */
export const JS_ORDER = [
  'tiers.js',
  'rng.js',
  'engine.js',
  'fx.js',
  'audio.js',
  'render.js',
  'debug.js',
  'main.js'
];

const STYLE_MARKER = '<!-- INLINE_STYLES -->';
const SCRIPT_MARKER = '<!-- INLINE_SCRIPTS -->';

// The only absolute URL allowed in the artifact is the SVG namespace inside the inline favicon data URI.
const ALLOWED_ABSOLUTE_URLS = new Set(['http://www.w3.org/2000/svg']);

// The game is offline-only. These APIs would let a future change quietly reintroduce loading/network calls.
const FORBIDDEN_JS_APIS = [
  ['fetch()', /\bfetch\s*\(/],
  ['XMLHttpRequest', /\bXMLHttpRequest\b/],
  ['WebSocket', /\bWebSocket\b/],
  ['EventSource', /\bEventSource\b/],
  ['navigator.sendBeacon', /\bsendBeacon\b/],
  ['dynamic import()', /\bimport\s*\(/],
  ['new Image()', /\bnew\s+Image\s*\(/],
  ['serviceWorker', /\bserviceWorker\b/],
  [
    'createElement of a resource-loading tag',
    /\bcreateElement\s*\(\s*["'`](?:img|image|script|link|iframe|frame|object|embed|audio|video|source|track)["'`]/i
  ],
  [
    'setAttribute of a resource attribute',
    /\bsetAttribute\s*\(\s*["'`](?:src|srcset|href|poster|data|action|formaction)["'`]/i
  ]
];

/** Ensure every source module in src/js is listed exactly once in JS_ORDER. */
export function checkModuleManifest(actualFiles, order = JS_ORDER) {
  const listed = actualFiles.filter((file) => file.endsWith('.js'));
  const actual = listed.slice().sort();
  const expected = order.slice().sort();
  const unlisted = actual.filter((file) => !expected.includes(file));
  const missing = expected.filter((file) => !actual.includes(file));
  const duplicates = [
    ...new Set([...listed.filter((file, index) => listed.indexOf(file) !== index), ...order.filter((file, index) => order.indexOf(file) !== index)])
  ];
  if (unlisted.length || missing.length || duplicates.length) {
    const details = [];
    if (unlisted.length) details.push(`not in JS_ORDER: ${unlisted.join(', ')}`);
    if (missing.length) details.push(`missing from src/js: ${missing.join(', ')}`);
    if (duplicates.length) details.push(`duplicated in JS_ORDER: ${[...new Set(duplicates)].join(', ')}`);
    throw new Error('build: src/js manifest mismatch (' + details.join('; ') + ')');
  }
  return true;
}

/** Validate CSS for anything that could load an external resource. */
export function validateCss(css) {
  if (/<\/style/i.test(css)) throw new Error('build: styles.css contains </style>');
  if (/@import\s+/i.test(css)) throw new Error('build: output must not use CSS @import');
  if (/image-set\s*\(/i.test(css)) throw new Error('build: CSS must not use image-set() to load resources');
  const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;
  let match;
  while ((match = urlRe.exec(css))) {
    const value = String(match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (!/^data:/i.test(value)) {
      throw new Error(`build: CSS must not load external resources (url(${value}))`);
    }
  }
  return css;
}

/** Extract start tags from HTML while respecting quoted attribute values (so `>` inside quotes is safe). */
export function extractTemplateTags(html) {
  const tags = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    if (html.startsWith('<!--', lt)) {
      const close = html.indexOf('-->', lt + 4);
      i = close === -1 ? html.length : close + 3;
      continue;
    }
    if (!/[a-zA-Z]/.test(html[lt + 1] || '')) {
      i = lt + 1;
      continue;
    }
    let j = lt + 1;
    let quote = null;
    for (; j < html.length; j++) {
      const ch = html[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
    }
    tags.push(html.slice(lt, Math.min(j + 1, html.length)));
    i = j + 1;
  }
  return tags;
}

/** Validate the HTML shell before styles/scripts are inlined. */
export function validateTemplateHtml(template) {
  // The build injects exactly one <style> and one <script>; raw markup in the template is not allowed.
  if (/<\s*(?:style|script)\b/i.test(template)) {
    throw new Error('build: template must not contain inline <style> or <script> elements (use build markers)');
  }
  if (/<meta\b[^>]*\bhttp-equiv\s*=\s*["']?refresh\b/i.test(template)) {
    throw new Error('build: template must not contain a meta refresh redirect');
  }
  for (const tag of extractTemplateTags(template)) {
    if (/^<meta\b/i.test(tag) && /\bhttp-equiv\s*=\s*["']?refresh\b/i.test(tag)) {
      throw new Error('build: template must not contain a meta refresh redirect');
    }
    if (/(?:^|\s)(?:src|srcset|poster|data|action|formaction|background)\s*=/i.test(tag)) {
      throw new Error(`build: template must not reference external resources (${tag.slice(0, 80)})`);
    }
    const hrefRe = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    let href;
    while ((href = hrefRe.exec(tag))) {
      const value = String(href[1] ?? href[2] ?? href[3] ?? '').trim();
      if (!/^(?:data:|#)/i.test(value)) {
        throw new Error(`build: template href must be inline data or a fragment (${value.slice(0, 80)})`);
      }
    }
    if (/\burl\s*\(/i.test(tag)) {
      throw new Error(`build: template markup must not contain CSS url() (${tag.slice(0, 80)})`);
    }
  }
  return template;
}

/** Validate a JS source module for inline-script safety and forbidden loading/network APIs. */
export function validateJsSource(name, code) {
  if (!code.trim()) throw new Error(`build: src/js/${name} is empty`);
  if (/<\/script/i.test(code)) throw new Error(`build: src/js/${name} contains </script>`);
  for (const [label, pattern] of FORBIDDEN_JS_APIS) {
    if (pattern.test(code)) {
      throw new Error(`build: src/js/${name} uses forbidden network/loading API: ${label}`);
    }
  }
  // Quoted protocol-relative URLs, with or without a trailing path/port (e.g. '//cdn.example.com').
  if (/(["'`])\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#][^"'`\s]*)?/i.test(code)) {
    throw new Error(`build: src/js/${name} contains a protocol-relative external URL`);
  }
  const urls = code.match(/https?:\/\/[^\s"'`<>)]+/gi) || [];
  for (const raw of urls) {
    const cleaned = raw.replace(/[.,;:]+$/, '');
    if (!ALLOWED_ABSOLUTE_URLS.has(cleaned)) {
      throw new Error(`build: src/js/${name} contains an external URL: ${cleaned}`);
    }
  }
  return code;
}

/** Final output checks: no unresolved markers, no external URLs beyond the inline SVG namespace. */
export function validateOutputHtml(html) {
  if (html.includes(STYLE_MARKER) || html.includes(SCRIPT_MARKER)) {
    throw new Error('build: unresolved inline marker in output');
  }
  if (/<!--\s*INLINE_[A-Z_]+\s*-->/.test(html)) {
    throw new Error('build: unresolved inline marker in output');
  }
  const urls = html.match(/https?:\/\/[^\s"'`<>)]+/gi) || [];
  for (const raw of urls) {
    const cleaned = raw.replace(/[.,;:]+$/, '');
    if (!ALLOWED_ABSOLUTE_URLS.has(cleaned)) {
      throw new Error(`build: output contains an external URL: ${cleaned}`);
    }
  }
  return html;
}

export async function buildHtml() {
  const jsDir = path.join(SRC, 'js');
  checkModuleManifest(await readdir(jsDir), JS_ORDER);

  const template = await readFile(path.join(SRC, 'index.template.html'), 'utf8');
  validateTemplateHtml(template);
  const css = validateCss((await readFile(path.join(SRC, 'styles.css'), 'utf8')).trim());

  if (template.split(STYLE_MARKER).length !== 2) {
    throw new Error(`build: template must contain exactly one ${STYLE_MARKER}`);
  }
  if (template.split(SCRIPT_MARKER).length !== 2) {
    throw new Error(`build: template must contain exactly one ${SCRIPT_MARKER}`);
  }

  const chunks = [];
  for (const name of JS_ORDER) {
    const code = validateJsSource(name, (await readFile(path.join(jsDir, name), 'utf8')).trim());
    chunks.push(`/* ---------- ${name} ---------- */\n${code}`);
  }
  const js = chunks.join('\n\n');
  const html = template
    .replace(STYLE_MARKER, () => `<style>\n${css}\n</style>`)
    .replace(SCRIPT_MARKER, () => `<script>\n${js}\n</script>`);
  return validateOutputHtml(html);
}

async function main() {
  const check = process.argv.includes('--check');
  const html = await buildHtml();
  if (check) {
    let current = '';
    try {
      current = await readFile(OUT, 'utf8');
    } catch {
      console.error('build: index.html is missing; run `npm run build`');
      process.exitCode = 1;
      return;
    }
    if (current !== html) {
      console.error('build: index.html is stale; run `npm run build`');
      process.exitCode = 1;
      return;
    }
    console.log(`build: index.html is up to date (${Buffer.byteLength(html)} bytes)`);
    return;
  }
  await writeFile(OUT, html);
  console.log(`build: wrote index.html (${Buffer.byteLength(html)} bytes)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
