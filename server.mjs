import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/worker.mjs', ['worker.mjs', 'text/javascript; charset=utf-8']],
  ['/codec.mjs', ['codec.mjs', 'text/javascript; charset=utf-8']],
  ['/data.mjs', ['data.mjs', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/codec.wasm', ['codec.wasm', 'application/wasm']],
]);

function plain(response, code, message) {
  response.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
}

export function app() {
  return createServer(async (request, response) => {
    const host = request.headers.host || '';
    if (!/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host)) {
      return plain(response, 403, 'This server accepts local requests.');
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return plain(response, 405, 'Use GET or HEAD.');
    }
    const route = publicFiles.get(request.url);
    if (!route) return plain(response, 404, 'Resource not found.');
    const [file, type] = route;
    const path = fileURLToPath(new URL('./web/' + file, import.meta.url));
    let size;
    try {
      size = (await stat(path)).size;
    } catch {
      return plain(response, 503, 'Run node scripts/build.mjs before opening the dashboard.');
    }
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; object-src 'none'; frame-ancestors 'none'",
    });
    if (request.method === 'HEAD') response.end();
    else pipeline(createReadStream(path), response, () => {});
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  app().listen(8183, '127.0.0.1', () => console.log('WaveDelta is running at http://127.0.0.1:8183/'));
}
