import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPlaces, plain } from '../places.js';

test('finds places without accents and by country', () => {
  const places = [['Paris', 'France'], ['Paris', 'TX, United States'], ['Tromsø', 'Norway'], ['San José', 'Costa Rica']]
    .map(([name, region]) => ({ name, region, key: plain(name), regionKey: plain(region) }));
  const names = (q) => findPlaces(places, q).map((p) => `${p.name}, ${p.region}`);
  assert.deepEqual(names('tromso'), ['Tromsø, Norway']);
  assert.deepEqual(names('paris, uni'), ['Paris, TX, United States']);
  assert.deepEqual(names('jose'), ['San José, Costa Rica']);
});

test('finds parks by their short names', async () => {
  const { readFile } = await import('node:fs/promises');
  const landmarks = JSON.parse(await readFile('vendor/landmarks.json', 'utf8'));
  for (const name of ['Yellowstone National Park', 'Grand Canyon', 'Banff National Park', 'Zion National Park']) {
    assert.ok(landmarks.some(([n]) => n === name), name);
  }
  const places = [['Zion Grove', 'x'], ['Zion National Park', 'UT, United States']]
    .map(([name, region]) => ({ name, region, key: plain(name), short: plain(name).replace(' national park', ''), regionKey: plain(region) }));
  assert.equal(findPlaces(places, 'zion')[0].name, 'Zion National Park');
});
