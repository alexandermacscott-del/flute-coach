// Cuts a stream of pitch events into the notes a student actually played.
// Pure: segmentFeed() returns a new state plus any notes that just ended.
//
// A played note is a steady pitch held at least MIN_NOTE_MS. It ends when the
// sound stops, when loudness falls under 70% of its peak (re-tonguing between
// repeated notes), or when the pitch moves more than CHANGE_CENTS for
// CHANGE_MS (a slur to the next note). Its pitch is the median of its middle
// half, so the wobbly attack and release don't count.

import { pitchClassCents } from './music.js';

export const SEGMENT_DEFAULTS = {
  minNoteMs: 120,
  changeCents: 50,
  changeMs: 80,
  dipRatio: 0.7, // loudness under this share of the note's peak ends it (a soft re-tongue)
  riseRatio: 0.85, // after a dip, a new note starts once loudness is back over this share of the old peak,
  reattackRatio: 1.25, // or has risen this much from the bottom of the dip (a softer next note)
  settleMs: 60, // ignore loudness dips in a note's attack
  gapMs: 50, // a dropout shorter than this (the detector lost the note for a moment) does not end it
};

export function createSegmenter(options = {}) {
  return { options: { ...SEGMENT_DEFAULTS, ...options }, current: null, waitRise: null };
}

/**
 * @param event { time (ms), hz (number|null), level (0-1) }
 * @returns { state, notes } where notes are played notes { start, end, hz } that just ended
 */
export function segmentFeed(state, event) {
  const o = state.options;
  const notes = [];
  let current = state.current;
  let waitRise = state.waitRise;

  if (event.hz == null) {
    if (current && current.silentSince == null) {
      return { state: { ...state, current: { ...current, silentSince: event.time } }, notes };
    }
    // A short dropout while still loud is the detector losing the note; a quiet one is a re-tongue.
    if (current && event.time - current.silentSince < o.gapMs && event.level >= current.peak * o.dipRatio) return { state, notes };
    if (current) pushNote(notes, current, current.silentSince, o);
    return { state: { ...state, current: null, waitRise: null }, notes };
  }
  if (current?.silentSince != null) current = { ...current, silentSince: null };

  // After a re-tongue dip, wait until the sound comes back up before starting again.
  if (waitRise != null) {
    const low = Math.min(waitRise.low, event.level);
    if (event.level < Math.min(waitRise.peak * o.riseRatio, low * o.reattackRatio)) {
      return { state: { ...state, waitRise: { ...waitRise, low } }, notes };
    }
    waitRise = null;
  }

  if (!current) {
    return { state: { ...state, current: startNote(event), waitRise }, notes };
  }

  // Loudness dip: the student re-tongued.
  const settled = event.time - current.start >= o.settleMs;
  if (settled && event.level < current.peak * o.dipRatio) {
    pushNote(notes, current, event.time, o);
    return { state: { ...state, current: null, waitRise: { peak: current.peak, low: event.level } }, notes };
  }

  // Pitch moved away and stayed away: the next note began where it first moved.
  const reference = medianHz(current.frames.map((f) => f.hz));
  const away = Math.abs(pitchClassCents(event.hz, reference)) > o.changeCents;
  if (away) {
    const moved = [...current.moved, { time: event.time, hz: event.hz, level: event.level }];
    if (event.time - moved[0].time >= o.changeMs) {
      pushNote(notes, current, moved[0].time, o);
      const next = { start: moved[0].time, frames: moved, moved: [], peak: Math.max(...moved.map((f) => f.level)) };
      return { state: { ...state, current: next, waitRise }, notes };
    }
    return { state: { ...state, current: { ...current, moved }, waitRise }, notes };
  }

  // Back on the note: any brief wander was part of it.
  const frames = [...current.frames, ...current.moved, { time: event.time, hz: event.hz, level: event.level }];
  return {
    state: { ...state, current: { ...current, frames, moved: [], peak: Math.max(current.peak, event.level) }, waitRise },
    notes,
  };
}

/** End the note being played now, if any (the student pressed Finish, or a recording ended). */
export function segmentFlush(state, time) {
  const notes = [];
  if (state.current) pushNote(notes, state.current, state.current.silentSince ?? time, state.options);
  return { state: { ...state, current: null, waitRise: null }, notes };
}

/** Every played note in a whole pitch track. */
export function segmentAll(events, options) {
  let state = createSegmenter(options);
  const notes = [];
  for (const event of events) {
    const out = segmentFeed(state, event);
    state = out.state;
    notes.push(...out.notes);
  }
  const last = events.at(-1);
  if (last) notes.push(...segmentFlush(state, last.time).notes);
  return notes;
}

function startNote(event) {
  return { start: event.time, frames: [{ time: event.time, hz: event.hz, level: event.level }], moved: [], peak: event.level };
}

function pushNote(notes, note, end, o) {
  if (end - note.start < o.minNoteMs || note.frames.length === 0) return;
  const hzs = note.frames.map((f) => f.hz);
  const quarter = Math.floor(hzs.length / 4);
  const middle = hzs.length >= 4 ? hzs.slice(quarter, hzs.length - quarter) : hzs;
  notes.push({ start: note.start, end, hz: medianHz(middle) });
}

function medianHz(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}
