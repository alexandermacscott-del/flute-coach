// Fit a song onto a flute: pick a shift so every note has a fingering,
// preferring no overblown notes and the smallest shift. Pure.
//
// A note with free: true may be played in any octave (typed songs without
// octave marks); the fit then picks the octave the flute plays most easily,
// staying close to the previous note.

import { fingeringHz } from './flutes.js';
import { mod12, pitchClassCents } from './music.js';

const MAX_SHIFT = 12;
const OVERBLOW_COST = 10;
// How far off a note may be and still count. Notes the flute was taught by
// ear are exact; template guesses on a homemade flute can be well off. Never
// more than 60% of the way to the nearest other note in the song.
const LEARNED_TOLERANCE = 45;
const GUESS_TOLERANCE = 65;
const NEIGHBOUR_SHARE = 0.6;

export function fitSong(song, flute) {
  let best = null;
  for (let shift = -MAX_SHIFT; shift <= MAX_SHIFT; shift++) {
    const picks = pickFingerings(song.notes, flute.fingerings, shift);
    if (!picks) continue;
    const overblown = picks.filter((f) => f.overblow).length;
    const cost = overblown * OVERBLOW_COST + Math.abs(shift) + (shift < 0 ? 0.5 : 0);
    if (!best || cost < best.cost) best = { shift, cost, picks };
  }

  if (!best) return { ok: false, missingSteps: closestMiss(song.notes, flute.fingerings) };
  const notes = song.notes.map((note, index) => {
    const fingering = best.picks[index];
    return { ...note, index, fingering, targetHz: fingeringHz(flute, fingering) };
  });
  const pitches = [...new Set(notes.map((n) => n.targetHz))];
  return {
    ok: true,
    shift: best.shift,
    notes: notes.map((note) => ({ ...note, toleranceCents: toleranceFor(note, pitches) })),
  };
}

function toleranceFor(note, pitches) {
  const own = note.fingering.hz ? LEARNED_TOLERANCE : GUESS_TOLERANCE;
  const gaps = pitches
    .map((hz) => Math.abs(pitchClassCents(hz, note.targetHz)))
    .filter((cents) => cents > 1);
  return Math.round(Math.min(own, ...gaps.map((cents) => cents * NEIGHBOUR_SHARE)));
}

function pickFingerings(notes, fingerings, shift) {
  const picks = [];
  let previous = null;
  for (const note of notes) {
    const options = candidates(note, fingerings, shift);
    if (options.length === 0) return null;
    const pick = options.reduce((a, b) => (better(b, a, previous) ? b : a));
    picks.push(pick);
    previous = pick;
  }
  return picks;
}

// The song steps left over in the key where the fewest are missing: the notes
// to teach the flute next.
function closestMiss(notes, fingerings) {
  let fewest = null;
  for (let shift = 0; Math.abs(shift) <= MAX_SHIFT; shift = shift > 0 ? -shift : 1 - shift) {
    const missing = [...new Set(notes.filter((n) => candidates(n, fingerings, shift).length === 0).map((n) => n.step))];
    if (!fewest || missing.length < fewest.length) fewest = missing;
  }
  return fewest;
}

function candidates(note, fingerings, shift) {
  const target = note.step + shift;
  return fingerings.filter((f) => (note.free ? mod12(f.step - target) === 0 : f.step === target));
}

// Prefer a normally blown fingering, then one learned by ear over a template
// guess, then the one closest to the previous note.
function better(a, b, previous) {
  if (a.overblow !== b.overblow) return !a.overblow;
  if (Boolean(a.hz) !== Boolean(b.hz)) return Boolean(a.hz);
  if (!previous) return a.step < b.step;
  return Math.abs(a.step - previous.step) < Math.abs(b.step - previous.step);
}
