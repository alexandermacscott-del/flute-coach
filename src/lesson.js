// Lesson engine: given fitted notes and a stream of pitch events, decide when
// the student has played the current note. Pure: feed() returns a new state.
//
// A note counts once it is held within its toleranceCents (set per note by the
// fit, else the lesson default) for holdMs, in any octave. When the next
// note has the same pitch, the student must stop or re-tongue between them
// (silence, or loudness dropping under 70% of its peak, a soft re-tongue) so one long note is
// not counted twice.
//
// Moving on (giveUpMs): a student who keeps playing but never lands the note
// (the app hears it out of tune, or hears sound but no clear note) is moved on
// to the next note once they have been sounding for giveUpMs in all. That
// note is counted in skipped. Off (null) unless asked for.

import { pitchClassCents } from './music.js';

export const LESSON_DEFAULTS = { toleranceCents: 40, holdMs: 300, releaseRatio: 0.7, giveUpMs: null, wobbleMs: 0, anyNote: false };
// anyNote (easy mode): any steady note counts as the current one, so a student
// can play the whole song through. The next note is counted once they re-tongue
// or move to a different pitch (more than NEW_PITCH_CENTS away).
const NEW_PITCH_CENTS = 50;
export const SOUNDING_LEVEL = 0.01; // louder than this is the student playing, clear note or not
const MAX_FRAME_GAP_MS = 100;

export function createLesson(notes, options = {}) {
  return {
    notes,
    options: { ...LESSON_DEFAULTS, ...options },
    index: 0,
    heldSince: null,
    wrongSince: null,
    wrongCounted: false,
    needRelease: false,
    peakLevel: 0,
    mistakes: 0,
    skipped: 0,
    triedMs: 0,
    lastTime: null,
    lastHeardHz: null,
    lastCents: null,
    done: notes.length === 0,
  };
}

export function currentNote(state) {
  return state.notes[state.index] ?? null;
}

export function toleranceOf(state, note = currentNote(state)) {
  return note?.toleranceCents ?? state.options.toleranceCents;
}

export function jumpTo(state, index) {
  const clamped = Math.max(0, Math.min(index, state.notes.length));
  return { ...resetAttempt(state), index: clamped, triedMs: 0, needRelease: false, done: clamped >= state.notes.length };
}

/** @param event { time (ms), hz (number|null), level (0-1) } */
export function feed(state, event) {
  if (state.done) return state;
  const target = currentNote(state);
  const { holdMs, releaseRatio } = state.options;
  const toleranceCents = toleranceOf(state, target);

  const gap = state.lastTime == null ? 0 : Math.max(0, Math.min(MAX_FRAME_GAP_MS, event.time - state.lastTime));
  state = { ...state, lastTime: event.time };

  // A wobble: a moment out of tune (or unclear) in the middle of holding the
  // right note does not restart the hold, as long as it is shorter than wobbleMs.
  const wobbling = (sounding) => sounding && state.heldSince != null && !state.needRelease
    && event.time - (state.offSince ?? event.time) < state.options.wobbleMs;

  if (event.hz == null) {
    if (wobbling(event.level >= SOUNDING_LEVEL)) return { ...state, offSince: state.offSince ?? event.time };
    const quiet = { ...resetAttempt(state), needRelease: false, lastHeardHz: null, lastCents: null };
    return event.level >= SOUNDING_LEVEL ? tried(quiet, gap) : quiet;
  }

  const cents = pitchClassCents(event.hz, target.targetHz);
  const anyNote = state.options.anyNote;
  const inTune = anyNote || Math.abs(cents) <= toleranceCents;
  const heard = { lastHeardHz: event.hz, lastCents: cents };

  if (state.needRelease) {
    const movedOn = anyNote && state.countedHz != null && Math.abs(pitchClassCents(event.hz, state.countedHz)) > NEW_PITCH_CENTS;
    const released = !inTune || movedOn || event.level < state.peakLevel * releaseRatio;
    if (!released) return { ...state, ...heard, peakLevel: Math.max(state.peakLevel, event.level) };
    if (inTune) return { ...state, ...heard, needRelease: false, heldSince: null, peakLevel: event.level };
  }

  if (inTune) {
    const heldSince = state.heldSince ?? event.time;
    const peakLevel = Math.max(state.peakLevel, event.level);
    if (event.time - heldSince < holdMs) {
      return { ...state, ...heard, heldSince, offSince: null, peakLevel, wrongSince: null, wrongCounted: false, needRelease: false };
    }
    return advance({ ...state, ...heard, peakLevel });
  }

  if (wobbling(true)) return { ...state, ...heard, offSince: state.offSince ?? event.time };

  // Still sounding the note just played: that is the tail of a right note, not a mistake.
  const previous = state.notes[state.index - 1];
  if (previous && Math.abs(pitchClassCents(event.hz, previous.targetHz)) <= toleranceOf(state, previous)) {
    return { ...state, ...heard, heldSince: null, wrongSince: null, needRelease: false };
  }

  const wrongSince = state.wrongSince ?? event.time;
  const countIt = !state.wrongCounted && event.time - wrongSince >= holdMs;
  return tried({
    ...state,
    ...heard,
    heldSince: null,
    needRelease: false,
    wrongSince,
    wrongCounted: state.wrongCounted || countIt,
    mistakes: state.mistakes + (countIt ? 1 : 0),
  }, gap);
}

/** Add playing time on the current note; past giveUpMs, move on. */
function tried(state, gap) {
  const triedMs = state.triedMs + gap;
  const { giveUpMs } = state.options;
  if (giveUpMs == null || triedMs < giveUpMs) return { ...state, triedMs };
  return { ...advance(state), skipped: state.skipped + 1, needRelease: false, peakLevel: 0 };
}

/**
 * A played note ended (segment.js). If it was the current note all along,
 * in tune by its median, count it, even if the live frames wobbled too much
 * to hold the note for holdMs. indexAtStart: the lesson's index when the
 * played note began; if the lesson already moved on during it, the note was
 * counted live and is not counted again.
 */
export function feedPlayed(state, played, indexAtStart) {
  if (state.done || indexAtStart !== state.index) return state;
  const target = currentNote(state);
  if (!state.options.anyNote && Math.abs(pitchClassCents(played.hz, target.targetHz)) > toleranceOf(state, target)) return state;
  // The played note has ended, so a repeat of the same pitch needs no extra release.
  return { ...advance(state), needRelease: false, peakLevel: 0 };
}

/** Run a whole pitch track through the lesson from its current note. */
export function feedAll(state, events) {
  return events.reduce(feed, state);
}

/**
 * Check a recording played at tempo: short notes (half a beat) are shorter
 * than the live hold time, so judge them with a shorter one.
 */
export const RECORDING_HOLD_MS = 100;
export function feedRecording(state, events) {
  const checked = feedAll({ ...state, options: { ...state.options, holdMs: RECORDING_HOLD_MS } }, events);
  return { ...checked, options: state.options };
}

function advance(state) {
  const played = currentNote(state);
  const index = state.index + 1;
  const next = state.notes[index];
  const sameAgain = next && (state.options.anyNote || Math.abs(pitchClassCents(next.targetHz, played.targetHz)) < toleranceOf(state, next));
  return {
    ...resetAttempt(state),
    index,
    triedMs: 0,
    needRelease: Boolean(sameAgain),
    peakLevel: sameAgain ? state.peakLevel : 0,
    lastHeardHz: state.lastHeardHz,
    lastCents: state.lastCents,
    countedHz: state.lastHeardHz,
    done: index >= state.notes.length,
  };
}

function resetAttempt(state) {
  return { ...state, heldSince: null, offSince: null, wrongSince: null, wrongCounted: false, peakLevel: 0 };
}
