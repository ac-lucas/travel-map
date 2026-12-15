// Local server for the travel map. Serves public/ and saves pins and photos
// into public/data, so everything you add is a file that git can track.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const PUBLIC = fileURLToPath(new URL('./public', import.meta.url));
const DATA = process.env.TRAVEL_MAP_DATA || join(PUBLIC, 'data');
const PINS = join(DATA, 'pins.json');
const IMAGES = join(DATA, 'images');
const PORT = Number(process.env.PORT) || 4173;
const IMAGE_NAME = /^[0-9a-f-]{36}\.jpg$/;
const STATUSES = new Set(['', 'been', 'passed', 'want']);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

const fail = (status, message) => Object.assign(new Error(message), { status });

async function readPins() {
  try {
    return JSON.parse(await readFile(PINS, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writePins(pins) {
  const tmp = PINS + '.tmp';
  await writeFile(tmp, JSON.stringify(pins, null, 2) + '\n');
  await rename(tmp, PINS);
}

// One change at a time, so two quick saves can't overwrite each other.
let queue = Promise.resolve();
function changePins(change) {
  const run = queue.then(async () => writePins(change(await readPins())));
  queue = run.catch(() => {});
  return run;
}

async function body(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw fail(413, 'That file is too big.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function cleanPin(id, raw) {
  const text = (value, max) => String(value ?? '').trim().slice(0, max);
  const status = (value) => (STATUSES.has(value) ? value : '');
  const pin = {
    id,
    name: text(raw?.name, 120),
    lon: typeof raw?.lon === 'number' ? raw.lon : NaN,
    lat: typeof raw?.lat === 'number' ? raw.lat : NaN,
    without: status(raw?.without),
    with: status(raw?.with),
    times: (Array.isArray(raw?.times) ? raw.times : [])
      .map((t) => ({
        label: text(t?.label, 60),
        months: [...new Set(Array.isArray(t?.months) ? t.months : [])].filter((m) => Number.isInteger(m) && m >= 1 && m <= 12).sort((a, b) => a - b),
      }))
      .filter((t) => t.months.length),
    notes: text(raw?.notes, 5000),
    images: (Array.isArray(raw?.images) ? raw.images : []).filter((name) => IMAGE_NAME.test(name)),
  };
  if (!pin.name) throw fail(400, 'The pin needs a name.');
  if (!(Math.abs(pin.lon) <= 180 && Math.abs(pin.lat) <= 90)) throw fail(400, 'The pin needs a spot on the map.');
  if (!pin.without && !pin.with) throw fail(400, 'The pin needs a type.');
  return pin;
}

async function api(req, res, path) {
  const json = (value) => {
    res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  // Other websites open in the same browser must not be able to write here.
  if (req.method !== 'GET' && req.headers.origin !== `http://${req.headers.host}`) throw fail(403, 'Not allowed.');

  if (path === '/api/pins' && req.method === 'GET') return json(await readPins());

  const id = path.match(/^\/api\/pins\/([0-9a-z-]{1,64})$/)?.[1];
  if (id && req.method === 'PUT') {
    let raw;
    try { raw = JSON.parse(await body(req, 200_000)); } catch (err) { throw err.status ? err : fail(400, 'Bad pin.'); }
    const pin = cleanPin(id, raw);
    await changePins((pins) => {
      const at = pins.findIndex((p) => p.id === id);
      return at < 0 ? [...pins, pin] : pins.with(at, pin);
    });
    return json(pin);
  }
  if (id && req.method === 'DELETE') {
    await changePins((pins) => pins.filter((p) => p.id !== id));
    return json({ ok: true });
  }
  if (path === '/api/images' && req.method === 'POST') {
    const data = await body(req, 15_000_000);
    if (data[0] !== 0xff || data[1] !== 0xd8) throw fail(400, 'Not a JPEG.');
    const name = `${randomUUID()}.jpg`;
    await writeFile(join(IMAGES, name), data);
    return json({ name });
  }
  throw fail(404, 'Not found.');
}

async function file(req, res, path) {
  const inData = path.startsWith('/data/');
  const root = inData ? DATA : PUBLIC;
  const full = normalize(join(root, inData ? path.slice(5) : path === '/' ? 'index.html' : path));
  if (!full.startsWith(root + sep)) throw fail(404, 'Not found.');
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) throw fail(404, 'Not found.');
  res.writeHead(200, {
    'content-type': TYPES[extname(full)] || 'application/octet-stream',
    'content-length': info.size,
    'cache-control': 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(full).pipe(res);
}

// Photos removed from a pin stay on disk until the next start, so Undo works.
async function clearUnusedImages() {
  const used = new Set((await readPins()).flatMap((p) => p.images || []));
  for (const name of await readdir(IMAGES)) {
    if (IMAGE_NAME.test(name) && !used.has(name)) await unlink(join(IMAGES, name));
  }
}

await mkdir(IMAGES, { recursive: true });
await clearUnusedImages();

const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
createServer(async (req, res) => {
  try {
    if (!HOSTS.has(req.headers.host)) throw fail(403, 'Not allowed.');
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    await (path.startsWith('/api/') ? api(req, res, path) : file(req, res, path));
  } catch (err) {
    const status = err instanceof URIError ? 400 : err.status || 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) res.writeHead(status, { 'content-type': TYPES['.json'] });
    res.end(JSON.stringify({ error: status === 500 ? 'Could not save. Check the terminal.' : err.message }));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Travel map: http://localhost:${PORT}`));
