import test from 'node:test';
import assert from 'node:assert/strict';
import { centsBetween, hzToMidi, midiName, midiToHz, parseNoteName, solfege } from '../src/music.js';

test('A4 is MIDI 69 and 440 Hz both ways', () => {
  assert.equal(hzToMidi(440), 69);
  assert.equal(midiToHz(69), 440);
});

test('Hz and MIDI round trip across the flute range', () => {
  for (let m = 55; m <= 96; m++) assert.ok(Math.abs(hzToMidi(midiToHz(m)) - m) < 1e-9);
});

test('cents: one octave is 1200, one semitone is 100', () => {
  assert.ok(Math.abs(centsBetween(880, 440) - 1200) < 1e-9);
  assert.ok(Math.abs(centsBetween(midiToHz(70), midiToHz(69)) - 100) < 1e-9);
});

test('note names', () => {
  assert.equal(midiName(60), 'C4');
  assert.equal(midiName(67), 'G4');
  assert.equal(midiName(73), 'C#5');
  assert.equal(parseNoteName('G4'), 67);
  assert.equal(parseNoteName('C#5'), 73);
  assert.equal(parseNoteName('H2'), null);
});

test('do-re-mi names', () => {
  assert.deepEqual([0, 2, 4, 5, 7, 9, 11, 12].map(solfege), ['Do', 'Re', 'Mi', 'Fa', 'So', 'La', 'Ti', 'Do']);
  assert.equal(solfege(1), null);
});
