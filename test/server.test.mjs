import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { findPlaces, plain } from '../public/places.js';

const PORT = 4199;
const BASE = `http://localhost:${PORT}`;
let data, server;

before(async () => {
  data = await mkdtemp(join(tmpdir(), 'travel-map-'));
  server = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT, TRAVEL_MAP_DATA: data }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ready, no) => { server.stdout.once('data', ready); server.once('exit', () => no(new Error('server did not start'))); });
});
after(async () => { server.kill(); await rm(data, { recursive: true, force: true }); });

const pin = { name: 'Rome', lon: 12.5, lat: 41.9, without: '', with: 'want', times: [{ label: 'Spring', months: [5, 4, 4, 99] }], notes: 'hi', images: ['../../server.mjs'] };
const put = (id, body, origin = BASE) => fetch(`${BASE}/api/pins/${id}`, { method: 'PUT', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const saved = async () => JSON.parse(await readFile(join(data, 'pins.json'), 'utf8'));

test('saves, updates and deletes a pin, cleaning what it is given', async () => {
  assert.equal((await put('rome', pin)).status, 200);
  assert.deepEqual((await saved())[0], { id: 'rome', ...pin, times: [{ label: 'Spring', months: [4, 5] }], images: [] });
  await put('rome', { ...pin, with: 'been' });
  assert.deepEqual((await saved()).map((p) => p.with), ['been']);
  await fetch(`${BASE}/api/pins/rome`, { method: 'DELETE', headers: { origin: BASE } });
  assert.deepEqual(await saved(), []);
});

test('keeps every pin when many are saved at once', async () => {
  await Promise.all(Array.from({ length: 25 }, (_, i) => put(`p${i}`, pin)));
  assert.equal((await saved()).length, 25);
});

test('refuses incomplete pins and writes from other websites', async () => {
  assert.equal((await put('a', { ...pin, name: ' ' })).status, 400);
  assert.equal((await put('a', { ...pin, lon: null })).status, 400);
  assert.equal((await put('a', { ...pin, with: '' })).status, 400);
  assert.equal((await put('a', pin, 'https://example.com')).status, 403);
  const status = await new Promise((done) => request({ port: PORT, host: '127.0.0.1', path: '/api/pins', headers: { host: 'evil.test' } }, (r) => { r.resume(); done(r.statusCode); }).end());
  assert.equal(status, 403);
});

test('stores JPEGs only, and serves nothing outside public', async () => {
  const post = (body) => fetch(`${BASE}/api/images`, { method: 'POST', headers: { origin: BASE }, body });
  assert.equal((await post('not a photo')).status, 400);
  const { name } = await (await post(new Uint8Array([0xff, 0xd8, 0xff]))).json();
  assert.deepEqual(await readdir(join(data, 'images')), [name]);
  assert.equal((await fetch(`${BASE}/data/images/${name}`)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(`${BASE}/..%2fserver.mjs`)).status, 404);
  assert.equal((await fetch(`${BASE}/data/..%2f..%2fserver.mjs`)).status, 404);
});

test('finds places without accents and by country', () => {
  const places = [['Paris', 'France'], ['Paris', 'TX, United States'], ['Tromsø', 'Norway'], ['San José', 'Costa Rica']]
    .map(([name, region]) => ({ name, region, key: plain(name), regionKey: plain(region) }));
  const names = (q) => findPlaces(places, q).map((p) => `${p.name}, ${p.region}`);
  assert.deepEqual(names('tromso'), ['Tromsø, Norway']);
  assert.deepEqual(names('paris, uni'), ['Paris, TX, United States']);
  assert.deepEqual(names('jose'), ['San José, Costa Rica']);
});
