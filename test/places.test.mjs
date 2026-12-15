import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPlaces, plain } from '../public/places.js';

test('finds places without accents and by country', () => {
  const places = [['Paris', 'France'], ['Paris', 'TX, United States'], ['Tromsø', 'Norway'], ['San José', 'Costa Rica']]
    .map(([name, region]) => ({ name, region, key: plain(name), regionKey: plain(region) }));
  const names = (q) => findPlaces(places, q).map((p) => `${p.name}, ${p.region}`);
  assert.deepEqual(names('tromso'), ['Tromsø, Norway']);
  assert.deepEqual(names('paris, uni'), ['Paris, TX, United States']);
  assert.deepEqual(names('jose'), ['San José, Costa Rica']);
});
