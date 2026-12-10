import test from 'node:test';
import assert from 'node:assert/strict';
import { createLesson, feed, feedAll, feedRecording, jumpTo } from '../src/lesson.js';

const DO = 392;
const RE = 440;
const MI = 493.88;
const notes = [DO, RE, RE, MI].map((targetHz, index) => ({ index, targetHz, beats: 1 }));

/** Events every 20 ms: hold hz for ms, at a loudness level. */
function hold(hz, ms, start, level = 0.2) {
  const events = [];
  for (let t = 0; t <= ms; t += 20) events.push({ time: start + t, hz, level });
  return events;
}

test('a held right note advances; a short one does not', () => {
  let s = createLesson(notes);
  s = feedAll(s, hold(DO, 200, 0));
  assert.equal(s.index, 0);
  s = feedAll(s, hold(DO, 200, 220));
  assert.equal(s.index, 1);
});

test('a wrong note never advances and counts one mistake per attempt', () => {
  let s = createLesson(notes);
  s = feedAll(s, hold(MI, 1000, 0));
  assert.equal(s.index, 0);
  assert.equal(s.mistakes, 1);
});

test('one long note does not count for two repeated notes', () => {
  let s = createLesson(notes, { holdMs: 300 });
  s = feedAll(s, hold(DO, 400, 0));
  s = feedAll(s, hold(RE, 2000, 500));
  assert.equal(s.index, 2, 'second Re needs a fresh start');
});

test('a gap of silence lets the repeated note count', () => {
  let s = createLesson(notes);
  s = feedAll(s, hold(DO, 400, 0));
  s = feedAll(s, hold(RE, 400, 500));
  s = feed(s, { time: 950, hz: null, level: 0 });
  s = feedAll(s, hold(RE, 400, 1000));
  assert.equal(s.index, 3);
});

test('re-tonguing (loudness dip without silence) also counts', () => {
  let s = createLesson(notes);
  s = feedAll(s, hold(DO, 400, 0));
  s = feedAll(s, hold(RE, 400, 500, 0.2));
  s = feed(s, { time: 950, hz: RE, level: 0.05 });
  s = feedAll(s, hold(RE, 400, 1000, 0.2));
  assert.equal(s.index, 3);
});

test('the right note an octave off counts (beginners, and pitch-tracker octave jumps)', () => {
  let s = createLesson(notes);
  s = feedAll(s, hold(DO * 2, 600, 0));
  assert.equal(s.index, 1);
});

test('each note can carry its own tolerance', () => {
  const wide = notes.map((n) => ({ ...n, toleranceCents: 65 }));
  assert.equal(feedAll(createLesson(wide), hold(DO * 2 ** (55 / 1200), 400, 0)).index, 1);
  assert.equal(feedAll(createLesson(notes), hold(DO * 2 ** (55 / 1200), 400, 0)).index, 0);
});

test('slightly out of tune but within tolerance is accepted', () => {
  let s = createLesson(notes, { toleranceCents: 40 });
  s = feedAll(s, hold(DO * 2 ** (30 / 1200), 400, 0));
  assert.equal(s.index, 1);
});

test('finishing the last note marks the lesson done', () => {
  let s = jumpTo(createLesson(notes), 3);
  s = feedAll(s, hold(MI, 400, 0));
  assert.equal(s.done, true);
  assert.equal(feed(s, { time: 1000, hz: MI, level: 0.2 }), s);
});

test('recordings accept short notes but keep the live hold time afterwards', () => {
  const events = [...hold(DO, 140, 0), { time: 160, hz: null, level: 0 }, ...hold(RE, 140, 180)];
  const s = feedRecording(createLesson(notes), events);
  assert.equal(s.index, 2);
  assert.equal(s.options.holdMs, 300);
});

test('holding on to the previous note is not counted as a mistake', () => {
  let s = createLesson(notes);
  s = feedAll(s, hold(DO, 1500, 0));
  assert.equal(s.index, 1);
  assert.equal(s.mistakes, 0);
});

test('giving up: playing the wrong note long enough moves on and counts a skip', () => {
  let s = createLesson(notes, { giveUpMs: 1000 });
  s = feedAll(s, hold(DO * 2 ** (120 / 1200), 900, 0)); // far too high
  assert.equal(s.index, 0);
  s = feedAll(s, hold(DO * 2 ** (120 / 1200), 300, 1000)); // a new breath adds up
  assert.equal(s.index, 1);
  assert.equal(s.skipped, 1);
});

test('giving up: sound without a clear note counts too, silence does not', () => {
  let s = createLesson(notes, { giveUpMs: 1000 });
  for (let t = 0; t <= 3000; t += 20) s = feed(s, { time: t, hz: null, level: 0.001 });
  assert.equal(s.index, 0);
  for (let t = 3020; t <= 4200; t += 20) s = feed(s, { time: t, hz: null, level: 0.05 });
  assert.equal(s.index, 1);
});

test('giving up is off unless asked for', () => {
  const s = feedAll(createLesson(notes), hold(DO * 2 ** (120 / 1200), 5000, 0));
  assert.equal(s.index, 0);
});

test('a whole played note in tune counts when it ends, even if it never held steady', async () => {
  const { feedPlayed } = await import('../src/lesson.js');
  const s = createLesson(notes);
  assert.equal(feedPlayed(s, { start: 0, end: 400, hz: DO }, 0).index, 1);
  assert.equal(feedPlayed(s, { start: 0, end: 400, hz: RE }, 0).index, 0); // wrong note
  const moved = jumpTo(s, 1);
  assert.equal(feedPlayed(moved, { start: 0, end: 400, hz: RE }, 0).index, 1); // already counted live
  const repeat = feedPlayed(moved, { start: 0, end: 400, hz: RE }, 1);
  assert.equal(repeat.index, 2);
  assert.equal(repeat.needRelease, false);
});

test('wobbleMs: a short wobble while holding the right note does not restart the hold', () => {
  const wobble = (s0) => {
    let s = s0;
    s = feedAll(s, hold(DO, 160, 0));
    s = feedAll(s, hold(DO * 2 ** (80 / 1200), 60, 180)); // a moment sharp
    s = feed(s, { time: 260, hz: null, level: 0.2 }); // a moment unclear
    return feedAll(s, hold(DO, 100, 280));
  };
  assert.equal(wobble(createLesson(notes, { wobbleMs: 120 })).index, 1);
  assert.equal(wobble(createLesson(notes)).index, 0); // off by default
});

test('wobbleMs: a long stretch out of tune still restarts the hold', () => {
  let s = createLesson(notes, { wobbleMs: 120 });
  s = feedAll(s, hold(DO, 160, 0));
  s = feedAll(s, hold(DO * 2 ** (80 / 1200), 200, 180));
  s = feedAll(s, hold(DO, 100, 400));
  assert.equal(s.index, 0);
});

test('anyNote: any steady note moves on; a held note counts once', () => {
  let s = createLesson(notes, { anyNote: true });
  s = feedAll(s, hold(600, 400, 0)); // nowhere near DO
  assert.equal(s.index, 1);
  s = feedAll(s, hold(600, 600, 420)); // still the same note: not counted again
  assert.equal(s.index, 1);
  s = feedAll(s, hold(700, 400, 1040)); // a new pitch: the next note
  assert.equal(s.index, 2);
  s = feed(s, { time: 1460, hz: null, level: 0 }); // re-tongue
  s = feedAll(s, hold(700, 400, 1480)); // same pitch again after a break counts
  assert.equal(s.index, 3);
});
