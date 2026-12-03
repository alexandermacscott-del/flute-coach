// A run-through of a whole song: each played note is judged against the note
// expected next, the student carries on through mistakes, and a score comes
// out at the end. Pure: every function returns a new state.
//
// Staying in step: a played note that is wrong for the expected note but
// right for the one after means the student skipped a note, so the skipped one
// is marked missed. A repeat of the note just played (a fourth "bells") is
// ignored once instead of being held against the next note.

import { judgeNote } from './judge.js';
import { pitchClassCents } from './music.js';

/**
 * @param notes fitted notes { targetHz, toleranceCents, index, lyric, ... }
 * @param otherHz pitches of every note the flute can play (see judgeNote)
 */
export function createPerformance(notes, otherHz = []) {
  return { notes, otherHz, index: 0, verdicts: notes.map(() => null), ignoredAt: -1, done: notes.length === 0 };
}

/** @param played { start, end, hz } from segment.js */
export function performanceFeed(state, played) {
  if (state.done) return state;
  const { notes, otherHz, index } = state;
  const expected = notes[index];
  const verdict = judgeNote(played.hz, expected, otherHz);
  if (verdict.kind === 'right') return settle(state, index, verdict, 1);

  const previous = notes[index - 1];
  if (previous && state.ignoredAt !== index && !samePitch(previous, expected)
      && judgeNote(played.hz, previous, otherHz).kind === 'right') {
    return { ...state, ignoredAt: index };
  }

  const next = notes[index + 1];
  if (next && !samePitch(next, expected) && judgeNote(played.hz, next, otherHz).kind === 'right') {
    const verdicts = [...state.verdicts];
    verdicts[index] = { kind: 'missed', cents: null, heard: null };
    return settle({ ...state, verdicts }, index + 1, judgeNote(played.hz, next, otherHz), 2);
  }

  return settle(state, index, verdict, 1);
}

/** The student pressed Finish: every note not yet judged is missed. */
export function finishPerformance(state) {
  const verdicts = state.verdicts.map((v) => v ?? { kind: 'missed', cents: null, heard: null });
  return { ...state, verdicts, index: state.notes.length, done: true };
}

/**
 * { right, total, flat, sharp, wrong, missed, low, high, problems }
 * low = flat + wrong notes below (red), high = sharp + wrong notes above
 * (turquoise), problems = positions in notes that were not right.
 */
export function scorePerformance(state) {
  const count = (...kinds) => state.verdicts.filter((v) => v && kinds.includes(v.kind)).length;
  return {
    right: count('right'),
    total: state.notes.length,
    flat: count('flat'),
    sharp: count('sharp'),
    wrong: count('low', 'high'),
    missed: count('missed'),
    low: count('flat', 'low'),
    high: count('sharp', 'high'),
    problems: state.verdicts.flatMap((v, i) => (v && v.kind !== 'right' ? [i] : [])),
  };
}

function settle(state, at, verdict, advance) {
  const verdicts = [...state.verdicts];
  verdicts[at] = verdict;
  const index = state.index + advance;
  return { ...state, verdicts, index, ignoredAt: -1, done: index >= state.notes.length };
}

function samePitch(a, b) {
  return Math.abs(pitchClassCents(a.targetHz, b.targetHz)) < 1;
}
