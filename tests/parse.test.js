import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSong, songFromRecord } from '../src/songs/parse.js';
import { fitSong } from '../src/fit.js';
import { createFlute, teachFingering } from '../src/flutes.js';
import { STARTER_FLUTES } from '../src/starter-flutes.js';
import { midiName, hzToMidi } from '../src/music.js';

const steps = (r) => r.notes.map((n) => n.step);
const flute2 = () => createFlute(STARTER_FLUTES.find((f) => f.name === 'Flute 2'));
const letters = (fit) => fit.notes.map((n) => midiName(Math.round(hzToMidi(n.targetHz))).replace(/\d/, ''));

test('letters are read relative to the last note (the home note)', () => {
  const r = parseSong('E E E E E E E G C D E F F F F F E E E E D D E D G G F D C');
  assert.equal(r.ok, true);
  assert.deepEqual(steps(r).slice(0, 10), [4, 4, 4, 4, 4, 4, 4, 7, 0, 2]);
  assert.ok(r.notes.every((n) => n.free));
});

test('do-re-mi and numbers mean the same notes', () => {
  assert.deepEqual(steps(parseSong('do re mi fa so la ti')), steps(parseSong('1 2 3 4 5 6 7')));
  assert.deepEqual(steps(parseSong("sol do' 5,")), [7, 12, -5]);
  assert.equal(parseSong("do'").notes[0].free, false);
});

test('dashes hold notes, slashes halve them, bar lines are ignored', () => {
  const r = parseSong('E E E- | E/ E/ E--');
  assert.deepEqual(r.notes.map((n) => n.beats), [1, 1, 2, 0.5, 0.5, 3]);
});

test('each text line is a song line, and lyrics split on spaces and hyphens', () => {
  const r = parseSong('E E E-\nE G C D', 'Jin-gle bells, jin gle all the');
  assert.deepEqual(r.notes.map((n) => n.line), [0, 0, 0, 1, 1, 1, 1]);
  assert.deepEqual(r.notes.map((n) => n.lyric), ['Jin', 'gle', 'bells,', 'jin', 'gle', 'all', 'the']);
});

test('sharps, flats and octave digits', () => {
  const r = parseSong('F#4 Bb4 C5 F#4');
  assert.deepEqual(steps(r), [0, 4, 6, 0]);
  assert.equal(r.notes[0].free, false);
});

test('unknown words are reported, not guessed', () => {
  const r = parseSong('E E H E banana');
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 2);
  assert.match(r.errors[0], /"H"/);
  assert.equal(parseSong('   ').ok, false);
});

test('Jingle Bells typed in letters plays on Flute 2 without overblowing', () => {
  const r = parseSong('E E E- E E E- E G C D E---\nF F F F F E E E E D D E D- G-\nE E E- E E E- E G C D E---\nF F F F F E E E E G G F D C---');
  const fit = fitSong({ notes: r.notes }, flute2());
  assert.equal(fit.ok, true);
  assert.ok(fit.notes.every((n) => !n.fingering.overblow));
  assert.deepEqual(letters(fit).slice(7, 11), ['C#', 'F#', 'G#', 'A#'], 'G C D E -> so do re mi in F#');
});

test('free notes pick the octave closest to the previous note', () => {
  const fit = fitSong({ notes: parseSong('do re mi fa so la so fa mi re do').notes }, createFlute({ name: 'A' }));
  assert.equal(fit.ok, true);
  assert.equal(fit.notes.at(-1).fingering.id, 'f1', 'ends on low do, not high do');
});

test('a fingering the teacher taught is used by songs', () => {
  // Teach a half-holed fa-sharp (step 6) the template does not have.
  let flute = createFlute({ name: 'A', homeMidi: 60 });
  const r = parseSong('C D E F# G');
  assert.equal(fitSong({ notes: r.notes }, flute).ok, true, 'shifts to a key the template can play');
  flute = teachFingering(flute, [1, 1, 1, 0, 1, 1], 261.63 * 2 ** (6 / 12));
  const fit = fitSong({ notes: [{ step: 6, free: false, beats: 1 }] }, flute);
  assert.equal(fit.ok, true);
  assert.equal(fit.shift, 0);
  assert.deepEqual(fit.notes[0].fingering.holes, [1, 1, 1, 0, 1, 1]);
});

test('a stored song record becomes a lesson piece', () => {
  const piece = songFromRecord({ id: 'song-1', title: ' Ode ', notesText: 'mi mi fa so', lyricsText: '' });
  assert.equal(piece.title, 'Ode');
  assert.equal(piece.notes.length, 4);
  assert.equal(songFromRecord({ id: 'x', notesText: 'zzz' }), null);
});

test('a fingering learned by ear is chosen over a template guess for the same note', () => {
  // Teach that holes 1-3 covered (template "fa") really make "so".
  const flute = teachFingering(createFlute({ name: 'A', homeMidi: 66 }), [1, 1, 1, 0, 0, 0], 440 * 2 ** ((73 - 69) / 12));
  const fit = fitSong({ notes: [{ step: 7, free: false, beats: 1 }] }, flute);
  assert.deepEqual(fit.notes[0].fingering.holes, [1, 1, 1, 0, 0, 0]);
});

test('a dash on its own holds the note before it', () => {
  const r = parseSong('E E E - E G -- C');
  assert.equal(r.ok, true);
  assert.deepEqual(r.notes.map((n) => n.beats), [1, 1, 2, 1, 3, 1]);
});

test('a song that cannot fit names the notes to teach', () => {
  // A flute that only knows do, re and mi cannot play fa or so in any key.
  const flute = createFlute({ name: 'A' });
  flute.fingerings = flute.fingerings.filter((f) => ['f1', 'f2', 'f3'].includes(f.id));
  const fit = fitSong({ notes: parseSong('do re mi fa so').notes }, flute);
  assert.equal(fit.ok, false);
  assert.ok(fit.missingSteps.length > 0);
});
