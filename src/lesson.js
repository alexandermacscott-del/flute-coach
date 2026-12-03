// Lesson engine: given fitted notes and a stream of pitch events, decide when
// the student has played the current note. Pure: feed() returns a new state.
//
// A note counts once it is held within its toleranceCents (set per note by the
// fit, else the lesson default) for holdMs, in any octave. When the next
// note has the same pitch, the student must stop or re-tongue between them
// (silence, or loudness dropping to under half its peak) so one long note is
// not counted twice.

import { pitchClassCents } from './music.js';

export const LESSON_DEFAULTS = { toleranceCents: 40, holdMs: 300, releaseRatio: 0.5 };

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
  return { ...resetAttempt(state), index: clamped, needRelease: false, done: clamped >= state.notes.length };
}

/** @param event { time (ms), hz (number|null), level (0-1) } */
export function feed(state, event) {
  if (state.done) return state;
  const target = currentNote(state);
  const { holdMs, releaseRatio } = state.options;
  const toleranceCents = toleranceOf(state, target);

  if (event.hz == null) {
    return { ...resetAttempt(state), needRelease: false, lastHeardHz: null, lastCents: null };
  }

  const cents = pitchClassCents(event.hz, target.targetHz);
  const inTune = Math.abs(cents) <= toleranceCents;
  const heard = { lastHeardHz: event.hz, lastCents: cents };

  if (state.needRelease) {
    const released = !inTune || event.level < state.peakLevel * releaseRatio;
    if (!released) return { ...state, ...heard, peakLevel: Math.max(state.peakLevel, event.level) };
    if (inTune) return { ...state, ...heard, needRelease: false, heldSince: null, peakLevel: event.level };
  }

  if (inTune) {
    const heldSince = state.heldSince ?? event.time;
    const peakLevel = Math.max(state.peakLevel, event.level);
    if (event.time - heldSince < holdMs) {
      return { ...state, ...heard, heldSince, peakLevel, wrongSince: null, wrongCounted: false, needRelease: false };
    }
    return advance({ ...state, ...heard, peakLevel });
  }

  // Still sounding the note just played: that is the tail of a right note, not a mistake.
  const previous = state.notes[state.index - 1];
  if (previous && Math.abs(pitchClassCents(event.hz, previous.targetHz)) <= toleranceOf(state, previous)) {
    return { ...state, ...heard, heldSince: null, wrongSince: null, needRelease: false };
  }

  const wrongSince = state.wrongSince ?? event.time;
  const countIt = !state.wrongCounted && event.time - wrongSince >= holdMs;
  return {
    ...state,
    ...heard,
    heldSince: null,
    needRelease: false,
    wrongSince,
    wrongCounted: state.wrongCounted || countIt,
    mistakes: state.mistakes + (countIt ? 1 : 0),
  };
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
  const sameAgain = next && Math.abs(pitchClassCents(next.targetHz, played.targetHz)) < toleranceOf(state, next);
  return {
    ...resetAttempt(state),
    index,
    needRelease: Boolean(sameAgain),
    peakLevel: sameAgain ? state.peakLevel : 0,
    lastHeardHz: state.lastHeardHz,
    lastCents: state.lastCents,
    done: index >= state.notes.length,
  };
}

function resetAttempt(state) {
  return { ...state, heldSince: null, wrongSince: null, wrongCounted: false, peakLevel: 0 };
}
