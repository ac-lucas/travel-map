// Opens the map on this computer: serves public/, plus data/ so the pins that
// were saved here before Firebase can be copied over.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const FAKE = process.argv.includes('--fake'); // pretend Firebase, for testing
const PORT = Number(process.env.PORT) || (FAKE ? 4174 : 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.jpg': 'image/jpeg',
};

function locate(path) {
  if (FAKE && path === '/vendor/firebase.js') return at('test/fake-firebase.js');
  const [root, rest] = path.startsWith('/data/') ? [at('data'), path.slice(5)] : [at('public'), path === '/' ? '/index.html' : path];
  const full = normalize(join(root, rest));
  return full.startsWith(root + sep) ? full : null;
}

createServer(async (req, res) => {
  let full = null;
  try { full = locate(decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); } catch { /* bad address */ }
  const info = full && await stat(full).catch(() => null);
  if (!info?.isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': TYPES[extname(full)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`Travel map: http://localhost:${PORT}`));
