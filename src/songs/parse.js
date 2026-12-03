// Turns a song typed by a teacher into lesson notes. Pure.
//
// Accepted note spellings, mixed freely, separated by spaces:
//   letters      C D E F G A B, with # or b, optional octave digit (C5)
//   do-re-mi     do re mi fa so (sol) la ti (si)
//   numbers      1 2 3 4 5 6 7 (1 = do)
// Do-re-mi and numbers take ' for the octave above and , for the octave below.
// Each note is one beat; every "-" after it adds a beat, "/" makes it half a beat.
// A "-" on its own also holds the note before it. "|" (bar lines) is ignored. Each new line of text starts a new line of the song.
//
// Notes without an octave are "free": the lesson picks whichever octave the
// flute plays without overblowing, so beginners never need to know octaves.

import { mod12 } from '../music.js';

const LETTER_STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SOLFEGE_STEPS = { do: 0, re: 2, mi: 4, fa: 5, so: 7, sol: 7, la: 9, ti: 11, si: 11 };
const NUMBER_STEPS = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11 };

const TOKEN = /^(?:([A-Ga-g])([#b]?)(\d)?|(do|re|mi|fa|sol|so|la|ti|si|[1-7])([',]*))((?:-|\/)*)$/i;

export const MAX_NOTES = 400;

/**
 * @returns {{ ok: true, notes: Note[], tonicName: string } | { ok: false, errors: string[] }}
 *   Note = { step, free, beats, lyric, line }
 */
export function parseSong(notesText, lyricsText = '') {
  const errors = [];
  const parsed = [];
  String(notesText ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((lineText, line) => {
      for (const token of lineText.split(/[\s|]+/).filter(Boolean)) {
        if (/^-+$/.test(token) && parsed.length) {
          parsed.at(-1).beats += token.length;
          continue;
        }
        const note = parseToken(token);
        if (note) parsed.push({ ...note, line });
        else errors.push(`"${token}" is not a note I know.`);
      }
    });

  if (errors.length) return { ok: false, errors: errors.slice(0, 5) };
  if (parsed.length === 0) return { ok: false, errors: ['Type at least one note.'] };
  if (parsed.length > MAX_NOTES) return { ok: false, errors: [`That is more than ${MAX_NOTES} notes. Split the song into parts.`] };

  // Letter notes are absolute; make them relative to the last note, which is
  // almost always the song's home note (do).
  const letterTonic = [...parsed].reverse().find((n) => n.kind === 'letter');
  const notes = parsed.map((n) => {
    if (n.kind !== 'letter') return { step: n.step, free: n.free, beats: n.beats, line: n.line };
    if (n.octave == null) return { step: mod12(n.pc - letterTonic.pc), free: true, beats: n.beats, line: n.line };
    const tonicMidi = (letterTonic.octave ?? n.octave) * 12 + letterTonic.pc;
    return { step: n.octave * 12 + n.pc - tonicMidi, free: false, beats: n.beats, line: n.line };
  });

  const syllables = String(lyricsText ?? '').split(/[\s-]+/).filter(Boolean);
  return {
    ok: true,
    notes: notes.map((n, i) => ({ ...n, lyric: syllables[i] ?? '' })),
  };
}

function parseToken(token) {
  const m = TOKEN.exec(token);
  if (!m) return null;
  const [, letter, accidental, octave, syllable, marks, length] = m;
  const beats = noteLength(length);
  if (letter) {
    const pc = mod12(LETTER_STEPS[letter.toUpperCase()] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0));
    return { kind: 'letter', pc, octave: octave == null ? null : Number(octave), beats };
  }
  const key = syllable.toLowerCase();
  const base = SOLFEGE_STEPS[key] ?? NUMBER_STEPS[key];
  const shift = 12 * ([...marks].filter((c) => c === "'").length - [...marks].filter((c) => c === ',').length);
  return { kind: 'degree', step: base + shift, free: marks.length === 0, beats };
}

function noteLength(marks) {
  let beats = 1;
  for (const c of marks) beats = c === '-' ? beats + 1 : beats / 2;
  return beats;
}

/** Stored song record -> lesson piece, or null when it no longer parses. */
export function songFromRecord(record) {
  if (!record || typeof record.id !== 'string') return null;
  const result = parseSong(record.notesText, record.lyricsText);
  if (!result.ok) return null;
  return { id: record.id, title: cleanTitle(record.title), credit: 'Added by you', beatsPerBar: 4, notes: result.notes };
}

export function normalizeSongRecord(data) {
  if (!data || typeof data.id !== 'string') return null;
  return {
    id: data.id,
    title: cleanTitle(data.title),
    notesText: String(data.notesText ?? '').slice(0, 5000),
    lyricsText: String(data.lyricsText ?? '').slice(0, 5000),
    updatedAt: Number(data.updatedAt) || 0,
  };
}

export function newSongId() {
  return 'song-' + Math.random().toString(36).slice(2, 10);
}

function cleanTitle(title) {
  return String(title ?? '').trim().slice(0, 60) || 'My song';
}
