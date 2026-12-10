import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlute, fingeringHz, findFingering } from '../src/flutes.js';
import { tuneFromPractice } from '../src/tune.js';

const flute = createFlute({ name: 'Flute 1', homeMidi: 71 }); // B4
const home = findFingering(flute, [1, 1, 1, 1, 1, 1]);
const homeHz = fingeringHz(flute, home);

function entry(cents, holes = '111111', expectedHz = homeHz) {
  return { flute: 'Flute 1', holes, expectedHz, cents };
}

test('a fingering played sharp every time is retuned to where it is played', () => {
  const { flute: tuned, changes } = tuneFromPractice(flute, [entry(30), entry(35), entry(40), entry(500)]);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].cents, 35);
  const hz = fingeringHz(tuned, findFingering(tuned, [1, 1, 1, 1, 1, 1]));
  assert.ok(Math.abs(1200 * Math.log2(hz / homeHz) - 35) < 0.5);
});

test('too few notes, or ones already in tune, change nothing', () => {
  assert.equal(tuneFromPractice(flute, [entry(30), entry(30)]).changes.length, 0);
  assert.equal(tuneFromPractice(flute, [entry(2), entry(-2), entry(1)]).changes.length, 0);
});

test('notes from another flute are left out', () => {
  const other = [entry(30), entry(30), entry(30)].map((e) => ({ ...e, flute: 'Flute 2' }));
  assert.equal(tuneFromPractice(flute, other).changes.length, 0);
});

test('tuning again from the same notes changes nothing more', () => {
  const entries = [entry(30), entry(35), entry(40)];
  const once = tuneFromPractice(flute, entries).flute;
  assert.equal(tuneFromPractice(once, entries).changes.length, 0);
});

test('a whole flute played about a semitone sharp is retuned, steps kept', () => {
  const sharpBy = { '111111': 45, '111110': 110, '111100': 90, '111000': 107 };
  const entries = [];
  for (const [holes, cents] of Object.entries(sharpBy)) {
    const f = findFingering(flute, holes.split('').map(Number));
    for (const jitter of [-10, 0, 10]) entries.push({ flute: 'Flute 1', holes, expectedHz: fingeringHz(flute, f), cents: cents + jitter });
    entries.push({ flute: 'Flute 1', holes, expectedHz: fingeringHz(flute, f), cents: -300 }); // a slip onto another note
  }
  const { flute: tuned, shiftCents, changes } = tuneFromPractice(flute, entries);
  assert.equal(changes.length, 4);
  assert.ok(shiftCents > 80 && shiftCents < 110);
  for (const f of tuned.fingerings) assert.equal(f.step, flute.fingerings.find((g) => g.id === f.id).step);
  assert.equal(tuned.homeMidi, flute.homeMidi + 1); // untaught notes move with the flute
});
