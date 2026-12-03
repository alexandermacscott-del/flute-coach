import test from 'node:test';
import assert from 'node:assert/strict';
import { keySignature, noteShape, spellNote, writtenShift } from '../src/notation.js';
import { layoutRows, staffInfo, staffRowSvg } from '../src/ui/staff.js';
import { fitSong } from '../src/fit.js';
import { createFlute } from '../src/flutes.js';
import { STARTER_FLUTES } from '../src/starter-flutes.js';
import { JINGLE_BELLS } from '../src/songs/jingle-bells.js';
import { parseNoteName } from '../src/music.js';

const B = 11;
const FS = 6;

test('key signatures', () => {
  assert.equal(keySignature(B).count, 5);
  assert.deepEqual(Object.keys(keySignature(B).alter), ['F', 'C', 'G', 'D', 'A']);
  assert.equal(keySignature(FS).count, 6);
  assert.equal(keySignature(5).count, -1, 'F major has one flat');
  assert.equal(keySignature(0).count, 0);
});

test('notes in B major are spelled with sharps and need no accidentals', () => {
  const ds5 = spellNote(parseNoteName('D#5'), B);
  assert.deepEqual([ds5.letter, ds5.alter, ds5.octave, ds5.position, ds5.accidental], ['D', 1, 5, 6, null]);
  const e5 = spellNote(parseNoteName('E5'), B);
  assert.deepEqual([e5.letter, e5.position, e5.accidental], ['E', 7, null]);
  assert.equal(spellNote(parseNoteName('B4'), B).position, 4, 'B4 sits on the middle line');
});

test('notes outside the key get an accidental', () => {
  assert.equal(spellNote(parseNoteName('E4'), FS).accidental, 'n', 'E natural in F# major (the flat seventh)');
  assert.equal(spellNote(parseNoteName('F#4'), 0).accidental, '#');
  assert.equal(spellNote(parseNoteName('E4'), 0).position, 0, 'E4 is the bottom line');
  assert.equal(spellNote(parseNoteName('C4'), 0).position, -2, 'middle C needs a ledger line');
});

test('note lengths', () => {
  assert.equal(noteShape(1).head, 'filled');
  assert.equal(noteShape(2).head, 'hollow');
  assert.equal(noteShape(4).head, 'whole');
  assert.equal(noteShape(0.5).flags, 1);
  assert.equal(noteShape(3).dotted, true);
});

test('a high flute is written an octave down so it sits on the staff', () => {
  assert.equal(writtenShift([71, 74, 76]), 0);
  assert.equal(writtenShift([83, 86, 88]), -12);
});

const fluteFor = (name) => createFlute(STARTER_FLUTES.find((f) => f.name === name));

test('Jingle Bells on Flute 1: 16 bars, words under the notes, rows break at song lines', () => {
  const fit = fitSong(JINGLE_BELLS, fluteFor('Flute 1'));
  const info = staffInfo(fit.notes, JINGLE_BELLS.beatsPerBar);
  assert.equal(info.key.count, 5);
  assert.equal(info.notes.filter((p) => p.endsBar).length, 16);
  const wide = layoutRows(info, 10000);
  assert.equal(wide.length, 4, 'one row per song line when there is room');
  const narrow = layoutRows(info, 360);
  assert.ok(narrow.length > 4, 'narrow screens break long lines at bar lines');
  assert.equal(narrow.flat().length, fit.notes.length, 'every note drawn once');
  const svg = staffRowSvg(info, wide[0]);
  assert.equal((svg.match(/class="syl"/g) ?? []).length, wide[0].length);
  assert.match(svg, />Jin</);
});
