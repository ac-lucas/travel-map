// Runs the privacy rules in targaryen, a simulator of Firebase's rules engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import targaryen from 'targaryen';

const section = JSON.parse(await readFile(new URL('../database-rules.travel-map.json', import.meta.url), 'utf8'));
const pin = { name: 'Rome', lon: 12.5, lat: 41.9, with: 'want', times: [{ label: 'Spring', months: [4, 5] }], notes: 'hi', images: ['ab-12'] };
const photo = 'data:image/jpeg;base64,/9j/4AAQ';
const data = {
  otherApp: { secret: 1 },
  travel: { access: { 'a,b@gmail,com': 'edit', 'friend@gmail,com': 'view' }, pins: { rome: pin }, photos: { 'ab-12': photo } },
};
const db = targaryen.database({ rules: section }, data);
const as = (email, email_verified = true) => db.as(email === null ? null : { uid: 'u', token: { email, email_verified } });
const reads = (who, path) => who.read(path).allowed;
const writes = (who, path, value) => who.write(path, value).allowed;

const editor = as('A.B@gmail.com');
const viewer = as('friend@gmail.com');
const strangers = { 'signed out': as(null), 'another app user': as('x@gmail.com'), 'unverified lookalike': as('a.b@gmail.com', false), 'no email': db.as({ uid: 'u', token: {} }) };

test('editor can read and change everything in the map', () => {
  assert.ok(reads(editor, '/travel/pins') && reads(editor, '/travel/photos/ab-12'));
  assert.ok(writes(editor, '/travel/pins/new-1', pin));
  assert.ok(writes(editor, '/travel/pins/rome', null));
  assert.ok(writes(editor, '/travel/photos/cd-34', photo));
});
test('viewer can look but not change', () => {
  assert.ok(reads(viewer, '/travel/pins') && reads(viewer, '/travel/photos/ab-12'));
  assert.ok(!writes(viewer, '/travel/pins/new-1', pin) && !writes(viewer, '/travel/pins/rome', null) && !writes(viewer, '/travel/photos/ab-12', null));
});
for (const [name, who] of Object.entries(strangers)) {
  test(`${name} gets nothing`, () => {
    for (const path of ['/travel', '/travel/pins', '/travel/pins/rome', '/travel/photos/ab-12', '/travel/access']) assert.ok(!reads(who, path), path);
    assert.ok(!writes(who, '/travel/pins/new-1', pin) && !writes(who, '/travel/photos/cd-34', photo));
  });
}
test('nobody can read or change the access list through the app, beyond their own entry', () => {
  assert.ok(reads(viewer, '/travel/access/friend@gmail,com'));
  assert.ok(!reads(viewer, '/travel/access/a,b@gmail,com') && !reads(editor, '/travel/access'));
  assert.ok(!writes(viewer, '/travel/access/friend@gmail,com', 'edit') && !writes(editor, '/travel/access/x@gmail,com', 'edit'));
});
test("the map's rules give no access to other apps' data", () => {
  assert.ok(!reads(editor, '/otherApp') && !writes(editor, '/otherApp', 1) && !writes(editor, '/', null));
});
test('bad pins and photos are refused', () => {
  const bad = { noType: { ...pin, with: null }, badType: { ...pin, with: 'maybe' }, badSpot: { ...pin, lat: 91 }, noName: { ...pin, name: '' }, extra: { ...pin, html: 'x' }, badMonth: { ...pin, times: [{ months: [13] }] } };
  for (const [name, value] of Object.entries(bad)) assert.ok(!writes(editor, '/travel/pins/new-1', value), name);
  assert.ok(!writes(editor, '/travel/photos/cd-34', 'data:text/html;base64,AAAA'));
});
