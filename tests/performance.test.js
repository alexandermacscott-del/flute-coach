import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentAll } from '../src/segment.js';
import { judgeNote, letterName } from '../src/judge.js';
import { createPerformance, finishPerformance, performanceFeed, scorePerformance } from '../src/performance.js';
import { fitSong } from '../src/fit.js';
import { createFlute } from '../src/flutes.js';
import { STARTER_FLUTES } from '../src/starter-flutes.js';
import { JINGLE_BELLS } from '../src/songs/jingle-bells.js';

const cents = (hz, c) => hz * 2 ** (c / 1200);
const FRAME = 1000 / 60;

/** Pitch events for a take: [{ hz|null, ms, level? }] in order. */
function take(parts) { // keepLevel: a dropout where the sound stays loud (the detector lost the note)
  const events = [];
  let t = 0;
  for (const { hz, ms, level = 0.1, keepLevel = false } of parts) {
    for (const end = t + ms; t < end; t += FRAME) events.push({ time: t, hz, level: hz || keepLevel ? level : 0 });
  }
  return events;
}
const gap = { hz: null, ms: 80 };

// ---------- segment ----------

test('separate notes with gaps come out as separate played notes', () => {
  const notes = segmentAll(take([gap, { hz: 440, ms: 400 }, gap, { hz: 494, ms: 400 }, gap]));
  assert.equal(notes.length, 2);
  assert.ok(Math.abs(notes[0].hz - 440) < 1 && Math.abs(notes[1].hz - 494) < 1);
});

test('repeated notes split by a re-tongue (a loudness dip, no silence)', () => {
  const notes = segmentAll(take([
    { hz: 440, ms: 300, level: 0.1 }, { hz: 440, ms: 50, level: 0.03 },
    { hz: 440, ms: 300, level: 0.1 }, { hz: 440, ms: 50, level: 0.03 },
    { hz: 440, ms: 300, level: 0.1 }, gap,
  ]));
  assert.equal(notes.length, 3);
});

test('a slur to a new note splits where the pitch moved', () => {
  const notes = segmentAll(take([{ hz: 440, ms: 400 }, { hz: 494, ms: 400 }, gap]));
  assert.equal(notes.length, 2);
  assert.ok(Math.abs(notes[1].start - 400) < 2 * FRAME);
});

test('blips under 120 ms and short wobbles inside a note are ignored', () => {
  const notes = segmentAll(take([
    { hz: 600, ms: 70 }, gap,
    { hz: 440, ms: 200 }, { hz: 470, ms: 50 }, { hz: 440, ms: 200 }, gap,
  ]));
  assert.equal(notes.length, 1);
  assert.ok(Math.abs(notes[0].hz - 440) < 1);
});

test('a note still sounding at the end of a take is kept', () => {
  assert.equal(segmentAll(take([gap, { hz: 440, ms: 300 }])).length, 1);
});

// ---------- judge ----------

const MI = { targetHz: 466.16, toleranceCents: 60 };
const FA = 493.88;
const RE = 415.3;

test('each row of the colour table', () => {
  const others = [RE, MI.targetHz, FA];
  assert.equal(judgeNote(cents(MI.targetHz, 30), MI, others).kind, 'right');
  assert.equal(judgeNote(MI.targetHz * 2, MI, others).kind, 'right', 'octave off still counts');
  assert.equal(judgeNote(cents(MI.targetHz, -90), MI, others).kind, 'flat');
  assert.equal(judgeNote(cents(MI.targetHz, -95), MI, others).kind, 'flat', 're is 200 cents down, so -95 is still a flat mi');
  assert.equal(judgeNote(cents(MI.targetHz, -120), MI, others).kind, 'low', 'closer to re than to mi');
  assert.equal(judgeNote(FA, MI, others).kind, 'high', 'fa is a different note, not a sharp mi');
  assert.equal(judgeNote(cents(MI.targetHz, 70), MI, others).kind, 'high', 'closer to fa than to mi');
  assert.equal(judgeNote(RE, MI, others).kind, 'low');
  assert.equal(judgeNote(cents(MI.targetHz, 300), MI, []).kind, 'high', 'beyond 150 cents is a different note');
});

test('sharp needs room above the note', () => {
  const others = [RE, MI.targetHz];
  assert.equal(judgeNote(cents(MI.targetHz, 90), MI, others).kind, 'sharp');
});

test('letter names drop the octave', () => {
  assert.equal(letterName(466.16), 'A#');
  assert.equal(letterName(440), 'A');
});

// ---------- performance ----------

const flute2 = createFlute(STARTER_FLUTES.find((f) => f.name === 'Flute 2'));
const fit = fitSong(JINGLE_BELLS, flute2);
const flutePitches = fit.notes.map((n) => n.targetHz);
const play = (hz) => ({ start: 0, end: 300, hz });
const run = (hzs, notes = fit.notes) => hzs.reduce((s, hz) => performanceFeed(s, play(hz)), createPerformance(notes, [...new Set(flutePitches)]));

test('a perfect take scores every note', () => {
  const s = run(fit.notes.map((n) => n.targetHz));
  assert.equal(s.done, true);
  const score = scorePerformance(s);
  assert.equal(score.right, score.total);
  assert.deepEqual(score.problems, []);
});

test('one skipped note is missed, and the rest stay in step', () => {
  // Jingle Bells: mi mi mi mi mi mi mi so do re mi ... skip "do" (index 8).
  const hzs = fit.notes.map((n) => n.targetHz).filter((_, i) => i !== 8);
  const score = scorePerformance(run(hzs));
  assert.equal(score.right, score.total - 1);
  assert.equal(score.missed, 1);
  assert.deepEqual(score.problems, [8]);
});

test('an extra repeat of the note just played is ignored', () => {
  const hzs = fit.notes.map((n) => n.targetHz);
  hzs.splice(8, 0, hzs[7]); // play "so" twice
  const score = scorePerformance(run(hzs));
  assert.equal(score.right, score.total);
});

test('a take that is flat throughout comes out all flat', () => {
  // The first line up to "re" has no semitone steps, so 90 cents flat never lands on another note.
  const notes = fit.notes.slice(0, 10);
  const score = scorePerformance(run(notes.map((n) => cents(n.targetHz, -90)), notes));
  assert.equal(score.right, 0);
  assert.equal(score.flat, score.total);
});

test('one wrong note costs one note, not the rest of the song', () => {
  const hzs = fit.notes.map((n) => n.targetHz);
  hzs[3] = cents(hzs[3], 200); // a re-ish note instead of mi
  const score = scorePerformance(run(hzs));
  assert.equal(score.right, score.total - 1);
  assert.deepEqual(score.problems, [3]);
});

test('finishing early marks the rest missed', () => {
  const s = finishPerformance(run(fit.notes.slice(0, 5).map((n) => n.targetHz)));
  const score = scorePerformance(s);
  assert.equal(score.right, 5);
  assert.equal(score.missed, score.total - 5);
});

test('a dropout of a frame or two inside a note does not split it', () => {
  const notes = segmentAll(take([gap, { hz: 440, ms: 200 }, { hz: null, ms: 30, keepLevel: true }, { hz: 440, ms: 200 }, gap]));
  assert.equal(notes.length, 1);
});

test('a soft re-tongue (loudness dips to 60%) splits a repeated note', () => {
  const notes = segmentAll(take([gap, { hz: 440, ms: 400 }, { hz: 440, ms: 50, level: 0.06 }, { hz: 440, ms: 400 }, gap]));
  assert.equal(notes.length, 2);
});

test('a softer next note after a re-tongue still starts', () => {
  const notes = segmentAll(take([gap, { hz: 440, ms: 400 }, { hz: 440, ms: 50, level: 0.03 }, { hz: 440, ms: 400, level: 0.05 }, gap]));
  assert.equal(notes.length, 2);
});
