/**
 * Tiny dependency-free static server for the built game.
 * Serves only index.html from the repo root, so it is safe to run on localhost/LAN.
 *
 *   node tools/serve.mjs            # http://127.0.0.1:8080/
 *   PORT=9000 HOST=0.0.0.0 node tools/serve.mjs
 *   node tools/serve.mjs --debug    # also prints the ?debug=1 URL
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_INDEX = path.join(ROOT, 'index.html');

export function createStaticServer(options) {
  const opts = options || {};
  const indexPath = opts.indexPath ? path.resolve(opts.indexPath) : DEFAULT_INDEX;
  const onError = typeof opts.onError === 'function' ? opts.onError : (error) => console.error('serve: request failed:', error && error.message ? error.message : error);

  return http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method not allowed');
        return;
      }
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname === '/health') {
        const body = JSON.stringify({ ok: true, game: 'fruit-jumble' });
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(body),
          'Cache-Control': 'no-store'
        });
        res.end(method === 'HEAD' ? undefined : body);
        return;
      }
      if (url.pathname !== '/' && url.pathname !== '/index.html') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const html = await readFile(indexPath);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': html.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      });
      res.end(method === 'HEAD' ? undefined : html);
    } catch (error) {
      onError(error);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Server error');
      } else {
        res.destroy();
      }
    }
  });
}

function readValue(argv, index, flag) {
  if (index + 1 >= argv.length || argv[index + 1].startsWith('--')) {
    throw new Error(`serve: ${flag} needs a value`);
  }
  return argv[index + 1];
}

function parseArgs(argv) {
  const args = { port: Number(process.env.PORT || 8080), host: process.env.HOST || '127.0.0.1', debug: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port' || a === '-p') args.port = Number(readValue(argv, i++, a));
    else if (a === '--host') args.host = readValue(argv, i++, a);
    else if (a === '--debug') args.debug = true;
    else if (a === '--help' || a === '-h') return { help: true };
    else throw new Error('serve: unknown argument ' + a);
  }
  if (!Number.isInteger(args.port) || args.port < 0 || args.port > 65535) throw new Error('serve: invalid port');
  if (!args.host) throw new Error('serve: host must not be empty');
  return args;
}

function urlHost(host) {
  if (host === '0.0.0.0' || host === '::') return host === '::' ? '[::1]' : '127.0.0.1';
  if (host.includes(':') && !host.startsWith('[')) return `[${host}]`;
  return host;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node tools/serve.mjs [--port 8080] [--host 127.0.0.1] [--debug]');
    return;
  }
  const server = createStaticServer();
  server.on('error', (error) => {
    console.error('serve: ' + error.message);
    process.exitCode = 1;
  });
  server.listen(args.port, args.host, () => {
    const address = server.address();
    const port = address.port;
    const shownHost = urlHost(args.host);
    console.log(`Fruit Jumble is running at http://${shownHost}:${port}/`);
    if (args.host === '0.0.0.0' || args.host === '::') {
      console.log(`Listening on all interfaces (${args.host}:${port}); open the LAN address from a phone on the same Wi-Fi.`);
    }
    if (args.debug) console.log(`Debug inspector: http://${shownHost}:${port}/?debug=1`);
    console.log('Press Ctrl+C to stop.');
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}
