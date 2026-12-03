import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlute, findFingering, forgetFingering, normalizeFlute, renameFlute, teachFingering } from '../src/flutes.js';
import { midiToHz } from '../src/music.js';

test('teaching a known hole pattern updates that fingering', () => {
  const flute = teachFingering(createFlute({ name: 'A', homeMidi: 66 }), [1, 1, 0, 0, 0, 0], midiToHz(73) * 1.005);
  assert.equal(flute.fingerings.length, 8);
  assert.ok(findFingering(flute, [1, 1, 0, 0, 0, 0]).hz > 0);
});

test('teaching a new hole pattern adds a fingering with the right step', () => {
  const base = createFlute({ name: 'A', homeMidi: 66 });
  const flute = teachFingering(base, [1, 1, 1, 0, 1, 1], midiToHz(66 + 6));
  assert.equal(flute.fingerings.length, 9);
  const added = findFingering(flute, [1, 1, 1, 0, 1, 1]);
  assert.equal(added.step, 6);
  assert.equal(added.id, 'f9');
});

test('teaching the all-covered note sets the key and re-derives taught steps', () => {
  let flute = createFlute({ name: 'A', homeMidi: 60 });
  flute = teachFingering(flute, [1, 1, 0, 0, 0, 0], midiToHz(73));
  flute = teachFingering(flute, [1, 1, 1, 1, 1, 1], midiToHz(66));
  assert.equal(flute.homeMidi, 66);
  assert.equal(findFingering(flute, [1, 1, 0, 0, 0, 0]).step, 7);
});

test('the same holes blown harder are a separate fingering', () => {
  const flute = teachFingering(createFlute({ name: 'A' }), [1, 1, 1, 1, 1, 1], 800, { overblow: true });
  assert.equal(flute.fingerings.length, 9);
});

test('forgetting a template fingering clears its pitch; forgetting an added one removes it', () => {
  let flute = teachFingering(createFlute({ name: 'A' }), [1, 1, 1, 1, 1, 0], 440);
  flute = teachFingering(flute, [1, 0, 1, 0, 1, 0], 500);
  flute = forgetFingering(flute, 'f2');
  assert.equal(flute.fingerings.find((f) => f.id === 'f2').hz, null);
  flute = forgetFingering(flute, findFingering(flute, [1, 0, 1, 0, 1, 0]).id);
  assert.equal(flute.fingerings.length, 8);
});

test('teaching rejects bad input', () => {
  assert.throws(() => teachFingering(createFlute({ name: 'A' }), [1, 1], 440), RangeError);
  assert.throws(() => teachFingering(createFlute({ name: 'A' }), [1, 1, 1, 1, 1, 1], -1), RangeError);
});

test('before the home note is taught, a taught note corrects the octave of the key', () => {
  // Key guessed as F#4, but the flute really plays an octave higher.
  const flute = teachFingering(createFlute({ name: 'A', homeMidi: 66 }), [1, 1, 1, 1, 1, 0], midiToHz(80));
  assert.equal(flute.homeMidi, 78);
  assert.equal(findFingering(flute, [1, 1, 1, 1, 1, 0]).step, 2);
});

test('the teacher wins: holes taught a different note take that note', () => {
  const flute = teachFingering(createFlute({ name: 'A', homeMidi: 66 }), [1, 1, 1, 0, 0, 0], midiToHz(73));
  assert.equal(findFingering(flute, [1, 1, 1, 0, 0, 0]).step, 7);
});

test('forgetting a note taught by mistake puts the original guess back', () => {
  let flute = createFlute({ name: 'A', homeMidi: 66, steps: { f7: 10 } });
  const mi = flute.fingerings.find((f) => f.id === 'f3');
  // Taught with the wrong holes: a G (step 1) instead of mi.
  flute = teachFingering(flute, mi.holes, 440 * 2 ** ((67 - 69) / 12));
  assert.notEqual(flute.fingerings.find((f) => f.id === 'f3').step, 4);
  flute = forgetFingering(flute, 'f3');
  assert.equal(flute.fingerings.find((f) => f.id === 'f3').step, 4);
  // A flute-specific guess (all open = step 10) survives a teach and forget too.
  flute = forgetFingering(teachFingering(flute, [0, 0, 0, 0, 0, 0], 440), 'f7');
  assert.equal(flute.fingerings.find((f) => f.id === 'f7').step, 10);
});

test('flutes saved before guesses were stored still forget correctly', () => {
  const saved = createFlute({ name: 'A', homeMidi: 66 });
  saved.fingerings = saved.fingerings.map(({ guessStep, ...f }) => (f.id === 'f3' ? { ...f, step: 1, hz: 392 } : f));
  const flute = forgetFingering(normalizeFlute(saved), 'f3');
  assert.equal(flute.fingerings.find((f) => f.id === 'f3').step, 4);
});

test('a blank name keeps the old one', () => {
  assert.equal(renameFlute(createFlute({ name: 'Flute 2' }), '  ').name, 'Flute 2');
});
