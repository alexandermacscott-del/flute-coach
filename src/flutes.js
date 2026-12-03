// Flute profiles: which holes make which note. Pure; returns new objects.
//
// holes lists holes 1-6 from the mouth end; 1 = covered, 0 = open.
// step is semitones above the flute's home note (all holes covered).

import { centsBetween, hzToMidi, midiName, midiToHz } from './music.js';

export const HOLE_COUNT = 6;
export const DEFAULT_HOME_MIDI = 67; // G4, a common bansuri pitch; calibration replaces it

export const STANDARD_FINGERINGS = Object.freeze([
  { id: 'f1', step: 0, holes: [1, 1, 1, 1, 1, 1], overblow: false },
  { id: 'f2', step: 2, holes: [1, 1, 1, 1, 1, 0], overblow: false },
  { id: 'f3', step: 4, holes: [1, 1, 1, 1, 0, 0], overblow: false },
  { id: 'f4', step: 5, holes: [1, 1, 1, 0, 0, 0], overblow: false },
  { id: 'f5', step: 7, holes: [1, 1, 0, 0, 0, 0], overblow: false },
  { id: 'f6', step: 9, holes: [1, 0, 0, 0, 0, 0], overblow: false },
  { id: 'f7', step: 11, holes: [0, 0, 0, 0, 0, 0], overblow: false },
  { id: 'f8', step: 12, holes: [0, 1, 1, 1, 1, 1], overblow: true },
]);

export const FLUTE_COLORS = ['jade', 'clay', 'indigo', 'plum'];

/**
 * @param steps optional { fingeringId: step } for flutes that differ from the
 *   template, e.g. { f7: 10 } when all-open is a whole tone below the octave.
 */
export function createFlute({ id = newFluteId(), name, homeMidi = DEFAULT_HOME_MIDI, color = FLUTE_COLORS[0], steps = {} }) {
  return {
    id,
    name: cleanName(name),
    color,
    homeMidi,
    fingerings: STANDARD_FINGERINGS.map((f) => {
      const step = steps[f.id] ?? f.step;
      return { ...f, step, guessStep: step, holes: [...f.holes], hz: null };
    }),
    updatedAt: Date.now(),
  };
}

export function newFluteId() {
  return 'flute-' + Math.random().toString(36).slice(2, 10);
}

/** A blank name keeps the old one. */
export function renameFlute(flute, name) {
  return { ...flute, name: String(name ?? '').trim() ? cleanName(name) : flute.name, updatedAt: Date.now() };
}

/** Change the home note; template pitches follow, calibrated pitches are kept. */
export function setHomeNote(flute, homeMidi) {
  return { ...flute, homeMidi, updatedAt: Date.now() };
}

/** The pitch we expect from a fingering: measured if calibrated, else from the template. */
export function fingeringHz(flute, fingering) {
  return fingering.hz ?? midiToHz(flute.homeMidi + fingering.step);
}

export function homeFingering(flute) {
  return flute.fingerings[0];
}

/**
 * Store a measured pitch for one fingering. Recording the home fingering
 * also sets the flute's key. Steps of calibrated fingerings are re-derived
 * from the measured pitches, so flutes that differ from the template
 * (for example a dizi whose home note is "so") still map correctly.
 */
export function recordCalibration(flute, fingeringId, hz) {
  if (!(hz > 0)) throw new RangeError('hz must be a positive number');
  const fingerings = flute.fingerings.map((f) => (f.id === fingeringId ? { ...f, hz } : f));
  return rederive({ ...flute, fingerings });
}

/**
 * "These holes make this note": store a heard pitch for a hole pattern.
 * Updates the matching fingering, or adds a new one the flute did not know.
 */
export function teachFingering(flute, holes, hz, { overblow = false } = {}) {
  if (!(hz > 0)) throw new RangeError('hz must be a positive number');
  if (!Array.isArray(holes) || holes.length !== HOLE_COUNT) throw new RangeError('holes must list 6 holes');
  const clean = holes.map((h) => (h ? 1 : 0));
  const existing = findFingering(flute, clean, overblow);
  const fingerings = existing
    ? flute.fingerings.map((f) => (f === existing ? { ...f, hz } : f))
    : [...flute.fingerings, { id: newFingeringId(flute), step: 0, holes: clean, overblow, hz }];
  return rederive({ ...flute, fingerings }, existing ? null : fingerings.at(-1).id);
}

/**
 * Forget a taught pitch. Template fingerings fall back to their original
 * guess (so a note taught by mistake is fully undone); added ones are removed.
 */
export function forgetFingering(flute, fingeringId) {
  const standard = STANDARD_FINGERINGS.find((f) => f.id === fingeringId);
  const fingerings = standard
    ? flute.fingerings.map((f) => (f.id === fingeringId ? { ...f, hz: null, step: f.guessStep ?? standard.step } : f))
    : flute.fingerings.filter((f) => f.id !== fingeringId);
  return rederive({ ...flute, fingerings });
}

export function findFingering(flute, holes, overblow = false) {
  const key = holes.join('');
  return flute.fingerings.find((f) => f.holes.join('') === key && f.overblow === overblow) ?? null;
}

// Re-derive the key and every taught fingering's step from measured pitches.
// Until the all-covered note is taught, the key is a guess: its octave is
// corrected from the taught notes, and each step is kept in the octave the
// template expects (new fingerings: within the first octave).
function rederive(flute, newId = null) {
  const home = flute.fingerings.find((f) => f.holes.every(Boolean) && !f.overblow);
  let homeMidi = flute.homeMidi;
  if (home?.hz) {
    homeMidi = Math.round(hzToMidi(home.hz));
  } else {
    const anchor = flute.fingerings.find((f) => f.hz && f.id !== newId && STANDARD_STEP[f.id] != null);
    if (anchor) homeMidi += 12 * Math.round((hzToMidi(anchor.hz) - STANDARD_STEP[anchor.id] - homeMidi) / 12);
  }
  const homeHz = home?.hz ?? midiToHz(homeMidi);
  const fingerings = flute.fingerings.map((f) => {
    if (!f.hz) return f;
    const raw = Math.round(centsBetween(f.hz, homeHz) / 100);
    if (home?.hz) return { ...f, step: raw };
    const expected = f.id === newId ? 6 : f.guessStep ?? f.step;
    return { ...f, step: raw - 12 * Math.round((raw - expected) / 12) };
  });
  return { ...flute, homeMidi, fingerings, updatedAt: Date.now() };
}

const STANDARD_STEP = Object.fromEntries(STANDARD_FINGERINGS.map((f) => [f.id, f.step]));

function newFingeringId(flute) {
  let n = flute.fingerings.length + 1;
  while (flute.fingerings.some((f) => f.id === `f${n}`)) n++;
  return `f${n}`;
}

export function clearCalibration(flute) {
  return createFlute({ id: flute.id, name: flute.name, homeMidi: flute.homeMidi, color: flute.color });
}

export function calibratedCount(flute) {
  return flute.fingerings.filter((f) => f.hz).length;
}

/** Letter name of the note a fingering plays, e.g. "C#5". */
export function fingeringNoteName(flute, fingering) {
  return midiName(Math.round(hzToMidi(fingeringHz(flute, fingering))));
}

/** Fingerings from lowest to highest pitch. */
export function fingeringsByPitch(flute) {
  return [...flute.fingerings].sort((a, b) => fingeringHz(flute, a) - fingeringHz(flute, b));
}

/** Closest fingering to a heard pitch, with how far off it is in cents. */
export function nearestFingering(flute, hz) {
  let best = null;
  for (const fingering of flute.fingerings) {
    const cents = centsBetween(hz, fingeringHz(flute, fingering));
    if (!best || Math.abs(cents) < Math.abs(best.cents)) best = { fingering, cents };
  }
  return best;
}

/** Accepts stored data defensively; returns null if it is not a usable flute. */
export function normalizeFlute(data) {
  if (!data || typeof data.id !== 'string' || !Array.isArray(data.fingerings)) return null;
  const fingerings = data.fingerings
    .filter((f) => Array.isArray(f.holes) && f.holes.length === HOLE_COUNT && Number.isFinite(f.step))
    .map((f) => ({
      id: String(f.id),
      step: f.step,
      ...guessStepOf(f),
      holes: f.holes.map((h) => (h ? 1 : 0)),
      overblow: Boolean(f.overblow),
      hz: f.hz > 0 ? f.hz : null,
    }));
  if (fingerings.length === 0) return null;
  return {
    id: data.id,
    name: cleanName(data.name),
    color: FLUTE_COLORS.includes(data.color) ? data.color : FLUTE_COLORS[0],
    homeMidi: Number.isFinite(data.homeMidi) ? data.homeMidi : DEFAULT_HOME_MIDI,
    fingerings,
    updatedAt: Number(data.updatedAt) || 0,
  };
}

// Template fingerings remember their untaught step. Older saves lack it: an
// untaught fingering still has it as its step, a taught one gets the template's.
function guessStepOf(f) {
  if (Number.isFinite(f.guessStep)) return { guessStep: f.guessStep };
  const standard = STANDARD_FINGERINGS.find((s) => s.id === f.id);
  if (!standard) return {};
  return { guessStep: f.hz > 0 ? standard.step : f.step };
}

function cleanName(name) {
  const trimmed = String(name ?? '').trim().slice(0, 40);
  return trimmed || 'My flute';
}
