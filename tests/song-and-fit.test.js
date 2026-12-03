import test from 'node:test';
import assert from 'node:assert/strict';
import { JINGLE_BELLS, WARM_UP } from '../src/songs/jingle-bells.js';
import { fitSong } from '../src/fit.js';
import { createFlute, recordCalibration, teachFingering } from '../src/flutes.js';
import { midiToHz, midiName } from '../src/music.js';
import { STARTER_FLUTES } from '../src/starter-flutes.js';

test('Jingle Bells has 51 notes using only do, re, mi, fa, so', () => {
  assert.equal(JINGLE_BELLS.notes.length, 51);
  assert.deepEqual([...new Set(JINGLE_BELLS.notes.map((n) => n.step))].sort((a, b) => a - b), [0, 2, 4, 5, 7]);
});

test('every bar of Jingle Bells adds up to 4 beats', () => {
  let inBar = 0;
  let bars = 0;
  for (const note of JINGLE_BELLS.notes) {
    inBar += note.beats;
    assert.ok(inBar <= 4, `bar ${bars + 1} overflows at "${note.lyric}"`);
    if (inBar === 4) {
      bars++;
      inBar = 0;
    }
  }
  assert.equal(inBar, 0);
  assert.equal(bars, 16);
});

test('every note has a lyric and a line from 0 to 3', () => {
  for (const note of JINGLE_BELLS.notes) {
    assert.ok(note.lyric.length > 0);
    assert.ok(note.line >= 0 && note.line <= 3);
  }
});

test('on the standard template Jingle Bells needs no shift and no overblowing', () => {
  const fit = fitSong(JINGLE_BELLS, createFlute({ name: 'Test', homeMidi: 67 }));
  assert.equal(fit.ok, true);
  assert.equal(fit.shift, 0);
  assert.ok(fit.notes.every((n) => !n.fingering.overblow));
  assert.deepEqual(fit.notes[0].fingering.holes, [1, 1, 1, 1, 0, 0]); // mi
  assert.ok(Math.abs(fit.notes.at(-1).targetHz - midiToHz(67)) < 1e-9); // ends on do
});

test('a dizi-style flute (home note is so, with a flat 7th) still fits', () => {
  const steps = [0, 2, 4, 5, 7, 9, 10, 12];
  const homeHz = midiToHz(69);
  let flute = createFlute({ name: 'Dizi', homeMidi: 69 });
  flute.fingerings.forEach((f, i) => {
    flute = recordCalibration(flute, f.id, homeHz * 2 ** (steps[i] / 12));
  });
  const fit = fitSong(JINGLE_BELLS, flute);
  assert.equal(fit.ok, true);
  assert.ok(fit.notes.every((n) => !n.fingering.overblow));
});

test('a flute that cannot play the song reports which steps are missing', () => {
  const flute = createFlute({ name: 'Broken' });
  flute.fingerings = flute.fingerings.slice(0, 2); // only do and re
  const fit = fitSong(JINGLE_BELLS, flute);
  assert.equal(fit.ok, false);
  assert.deepEqual(fit.missingSteps.sort((a, b) => a - b), [4, 5, 7]);
});

test('calibrated pitches become the lesson targets', () => {
  let flute = createFlute({ name: 'Sharp', homeMidi: 67 });
  const sharp = 2 ** (30 / 1200);
  flute.fingerings.forEach((f) => {
    flute = recordCalibration(flute, f.id, midiToHz(67 + f.step) * sharp);
  });
  const fit = fitSong(WARM_UP, flute);
  assert.ok(Math.abs(fit.notes[0].targetHz - midiToHz(67) * sharp) < 1e-9);
  assert.equal(fit.shift, 0);
});

test("Gama's Flute 2 (F# to E) plays Jingle Bells in F# with the five lowest fingerings", () => {
  const preset = STARTER_FLUTES.find((f) => f.name === 'Flute 2');
  const flute = createFlute(preset);
  assert.equal(midiName(flute.homeMidi), 'F#4');
  assert.equal(flute.fingerings[6].step, 10, 'all open is E');
  const fit = fitSong(JINGLE_BELLS, flute);
  assert.equal(fit.ok, true);
  assert.equal(fit.shift, 0);
  const used = [...new Set(fit.notes.map((n) => n.fingering.id))].sort();
  assert.deepEqual(used, ['f1', 'f2', 'f3', 'f4', 'f5']);
  assert.deepEqual(
    [...new Set(fit.notes.map((n) => midiName(Math.round(69 + 12 * Math.log2(n.targetHz / 440)))))].sort(),
    ['A#4', 'B4', 'C#5', 'F#4', 'G#4'],
  );
});

test('fitted notes get a tolerance: wider for guesses, never near the next note', () => {
  const flute = createFlute({ name: 'A', homeMidi: 66 });
  const song = { notes: [0, 2, 4, 5].map((step) => ({ step, free: false, beats: 1 })) };
  const fit = fitSong(song, flute);
  const tol = Object.fromEntries(fit.notes.map((n) => [n.step, n.toleranceCents]));
  assert.equal(tol[0], 65, 'do: whole tones either side, so the full guess tolerance');
  assert.equal(tol[4], 60, 'mi: fa is only 100 cents away');
  const taught = fitSong(song, teachFingering(flute, [1, 1, 1, 1, 1, 1], 369.99));
  assert.equal(taught.notes[0].toleranceCents, 45, 'a note learned by ear is held to a tighter tolerance');
});

test('lessons start on Flute 1 (home note B), which plays Jingle Bells in B', () => {
  const preset = STARTER_FLUTES.find((f) => f.isDefault);
  assert.equal(preset.name, 'Flute 1');
  const fit = fitSong(JINGLE_BELLS, createFlute(preset));
  assert.equal(fit.ok, true);
  assert.equal(midiName(Math.round(69 + 12 * Math.log2(fit.notes[0].targetHz / 440))), 'D#5', 'mi in B major');
});
