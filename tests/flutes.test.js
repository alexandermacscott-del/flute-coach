import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calibratedCount, clearCalibration, createFlute, fingeringHz, nearestFingering,
  normalizeFlute, recordCalibration, renameFlute,
} from '../src/flutes.js';
import { midiToHz } from '../src/music.js';
import { browserStore, memoryStore } from '../src/store.js';
import { hintFor } from '../src/feedback.js';

test('a new flute has the 8 standard fingerings and no calibration', () => {
  const flute = createFlute({ name: '  Flute 1 ' });
  assert.equal(flute.name, 'Flute 1');
  assert.equal(flute.fingerings.length, 8);
  assert.equal(calibratedCount(flute), 0);
  assert.ok(flute.fingerings.every((f) => f.holes.length === 6));
});

test('recording the home fingering sets the key', () => {
  const flute = recordCalibration(createFlute({ name: 'A', homeMidi: 67 }), 'f1', midiToHz(62) * 1.01);
  assert.equal(flute.homeMidi, 62);
  assert.equal(calibratedCount(flute), 1);
});

test('calibration does not change the original object', () => {
  const flute = createFlute({ name: 'A' });
  recordCalibration(flute, 'f1', 400);
  assert.equal(flute.fingerings[0].hz, null);
});

test('calibration rejects non-positive pitches', () => {
  assert.throws(() => recordCalibration(createFlute({ name: 'A' }), 'f1', 0), RangeError);
});

test('clearCalibration keeps name and key but drops pitches', () => {
  const flute = recordCalibration(createFlute({ name: 'A' }), 'f1', midiToHz(64));
  const cleared = clearCalibration(renameFlute(flute, 'B'));
  assert.equal(cleared.name, 'B');
  assert.equal(cleared.homeMidi, 64);
  assert.equal(calibratedCount(cleared), 0);
});

test('nearestFingering finds the fingering and how far off it is', () => {
  const flute = createFlute({ name: 'A', homeMidi: 67 });
  const { fingering, cents } = nearestFingering(flute, fingeringHz(flute, flute.fingerings[2]) * 2 ** (10 / 1200));
  assert.equal(fingering.id, 'f3');
  assert.ok(Math.abs(cents - 10) < 1e-6);
});

test('normalizeFlute rejects junk and repairs bad fields', () => {
  assert.equal(normalizeFlute(null), null);
  assert.equal(normalizeFlute({ id: 'x', fingerings: [] }), null);
  const repaired = normalizeFlute({ ...createFlute({ name: 'A' }), color: 'neon', name: '' });
  assert.equal(repaired.color, 'jade');
  assert.equal(repaired.name, 'My flute');
});

test('memory store saves, replaces and removes flutes and songs separately', async () => {
  const store = memoryStore();
  const a = createFlute({ name: 'Flute 2' });
  const b = createFlute({ name: 'Flute 1' });
  await store.flutes.save(a);
  await store.flutes.save(b);
  await store.flutes.save(renameFlute(a, 'Flute 10'));
  assert.deepEqual((await store.flutes.list()).map((f) => f.name), ['Flute 1', 'Flute 10']);
  await store.flutes.remove(b.id);
  assert.equal((await store.flutes.list()).length, 1);
  await store.songs.save({ id: 'song-1', title: 'Ode', notesText: 'mi mi fa so' });
  assert.equal((await store.songs.list()).length, 1);
  assert.equal((await store.flutes.list()).length, 1);
});

test('browser store keeps flutes and songs under separate keys and skips junk', async () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
  const store = browserStore(storage);
  await store.songs.save({ id: 'song-1', title: 'Ode', notesText: 'mi' });
  data.set('flute-coach:flutes', JSON.stringify([{ junk: true }]));
  assert.deepEqual(await store.flutes.list(), []);
  assert.equal((await store.songs.list())[0].title, 'Ode');
});

test('hints: octave, almost, and wrong note', () => {
  assert.equal(hintFor(880, 440).kind, 'octave-high');
  assert.equal(hintFor(220, 440).kind, 'octave-low');
  assert.equal(hintFor(450, 440).kind, 'sharp');
  assert.equal(hintFor(440 * 2 ** (100 / 1200), 440).kind, 'wrong', 'a semitone away is a different fingering');
  assert.equal(hintFor(430, 440).kind, 'flat');
  const wrong = hintFor(523, 440, 'Re');
  assert.equal(wrong.kind, 'wrong');
  assert.match(wrong.text, /Re/);
});
