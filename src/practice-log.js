// Practice log: while the student plays a song, every note they play is
// written down with the note the app expected, how far off it was (cents)
// and how loud it was (a stand-in for how hard they blew). The log can be
// downloaded as a file, so the app can later be tuned to how this student
// really plays. Pure: practiceLogFeed() returns a new state plus new entries.

import { createSegmenter, segmentFeed } from './segment.js';
import { pitchClassCents } from './music.js';

export const PRACTICE_LOG_LIMIT = 20000;

export function createPracticeLog() {
  return { seg: createSegmenter(), frames: [] };
}

/**
 * @param event { time, hz, level } from the listener
 * @param context what the app wanted at this moment, or null when it wanted nothing:
 *   { mode, index, expectedHz, letter, step, toleranceCents, holes }
 * @returns { state, entries } entries are notes that just ended
 */
export function practiceLogFeed(state, event, context) {
  const frames = [...state.frames, { time: event.time, level: event.level, context }].filter((f) => event.time - f.time < 10000);
  const out = segmentFeed(state.seg, event);
  const entries = out.notes.map((played) => practiceEntry(played, frames)).filter(Boolean);
  return { state: { seg: out.state, frames }, entries };
}

function practiceEntry(played, frames) {
  const inside = frames.filter((f) => f.time >= played.start && f.time <= played.end);
  if (inside.length === 0) return null;
  // What the app wanted is read at the note's middle: by its end the lesson may already have moved on.
  const middle = (played.start + played.end) / 2;
  const at = inside.reduce((best, f) => (Math.abs(f.time - middle) < Math.abs(best.time - middle) ? f : best));
  const ctx = at.context;
  if (!ctx) return null;
  const levels = inside.map((f) => f.level).sort((a, b) => a - b);
  return {
    at: new Date().toISOString(),
    mode: ctx.mode,
    index: ctx.index,
    expected: ctx.letter,
    step: ctx.step,
    holes: ctx.holes,
    expectedHz: round(ctx.expectedHz, 2),
    playedHz: round(played.hz, 2),
    cents: round(pitchClassCents(played.hz, ctx.expectedHz), 1),
    toleranceCents: ctx.toleranceCents,
    ms: Math.round(played.end - played.start),
    level: round(levels[levels.length >> 1], 4),
    peak: round(levels[levels.length - 1], 4),
  };
}

/** Per expected note: how many times played and the median cents off. */
export function summarizePractice(entries) {
  const groups = new Map();
  for (const e of entries) {
    if (!groups.has(e.expected)) groups.set(e.expected, []);
    groups.get(e.expected).push(e.cents);
  }
  return [...groups].map(([expected, cents]) => {
    const sorted = [...cents].sort((a, b) => a - b);
    return { expected, count: cents.length, medianCents: sorted[sorted.length >> 1] };
  });
}

function round(x, places) {
  const f = 10 ** places;
  return Math.round(x * f) / f;
}
