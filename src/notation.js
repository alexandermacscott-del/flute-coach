// Music notation maths for drawing a song on a treble staff. Pure.
//
// Positions count diatonic steps up from the bottom staff line (E4 = 0), so
// even positions sit on lines and odd ones in spaces; the top line is F5 = 8.

import { mod12 } from './music.js';

const LETTERS = 'CDEFGAB';
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
// How each major key's home note is spelled, and its signature (+ sharps, - flats).
const TONIC_SPELLING = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const KEY_SIGNATURE = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
const SHARP_ORDER = 'FCGDAEB';
const FLAT_ORDER = 'BEADGCF';
// Treble-staff positions for the signature's sharps and flats, in order.
export const SHARP_POSITIONS = [8, 5, 9, 6, 3, 7, 4];
export const FLAT_POSITIONS = [4, 7, 3, 6, 2, 5, 1];
// Scale degree (0 = do) for each semitone above the home note; chromatic notes
// borrow the degree below (raised), except the flat seventh.
const DEGREE_OF_STEP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 6, 6];

/** { count, alter: { F: 1, C: 1, ... } } for the major key on tonicPc. */
export function keySignature(tonicPc) {
  const count = KEY_SIGNATURE[mod12(tonicPc)];
  const order = count >= 0 ? SHARP_ORDER : FLAT_ORDER;
  const alter = {};
  for (const letter of order.slice(0, Math.abs(count))) alter[letter] = Math.sign(count);
  return { count, alter };
}

/**
 * Spell a MIDI note in the major key on tonicPc.
 * @returns { letter, alter (-2..2), octave, position, accidental } accidental
 *   is what to print beside the note against the key signature: null, '#', 'b' or 'n'
 */
export function spellNote(midi, tonicPc) {
  const tonic = mod12(tonicPc);
  const degree = DEGREE_OF_STEP[mod12(midi - tonic)];
  const letterIndex = (LETTERS.indexOf(TONIC_SPELLING[tonic][0]) + degree) % 7;
  const letter = LETTERS[letterIndex];
  let alter = mod12(midi - LETTER_PC[letterIndex]);
  if (alter > 6) alter -= 12;
  const octave = Math.floor((midi - alter) / 12) - 1;
  const position = (octave - 4) * 7 + letterIndex - 2;
  const keyAlter = keySignature(tonic).alter[letter] ?? 0;
  const accidental = alter === keyAlter ? null : alter === 0 ? 'n' : alter > 0 ? '#' : 'b';
  return { letter, alter, octave, position, accidental };
}

/**
 * How to draw a note of this many beats (quarter note = 1 beat).
 * @returns { head: 'filled'|'hollow'|'whole', stem, flags, dotted }
 */
export function noteShape(beats) {
  const shapes = [
    [4, { head: 'whole', stem: false, flags: 0, dotted: false }],
    [3, { head: 'hollow', stem: true, flags: 0, dotted: true }],
    [2, { head: 'hollow', stem: true, flags: 0, dotted: false }],
    [1.5, { head: 'filled', stem: true, flags: 0, dotted: true }],
    [1, { head: 'filled', stem: true, flags: 0, dotted: false }],
    [0.75, { head: 'filled', stem: true, flags: 1, dotted: true }],
    [0.5, { head: 'filled', stem: true, flags: 1, dotted: false }],
    [0.25, { head: 'filled', stem: true, flags: 2, dotted: false }],
  ];
  const [, shape] = shapes.reduce((best, s) => (Math.abs(s[0] - beats) < Math.abs(best[0] - beats) ? s : best));
  return shape;
}

/**
 * Octaves to write the song lower (or higher) so it sits on the staff, the way
 * high flutes are often written: a multiple of 12, or 0.
 */
export function writtenShift(midis) {
  if (midis.length === 0) return 0;
  const sorted = [...midis].sort((a, b) => a - b);
  const middle = sorted[sorted.length >> 1];
  return -12 * Math.round((middle - 71) / 12) || 0; // keep the middle near B4, the staff's middle line
}

/** The song's home note as a pitch class, from any fitted note. */
export function tonicPitchClass(note, midi) {
  return mod12(Math.round(midi) - note.step);
}
