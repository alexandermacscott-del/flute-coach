import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPracticeLog, practiceLogFeed, summarizePractice } from '../src/practice-log.js';

const ctx = { mode: 'learn', index: 0, expectedHz: 440, letter: 'A', step: 0, toleranceCents: 40, holes: '111111' };

test('a played note is logged with cents off and loudness', () => {
  let state = createPracticeLog();
  const entries = [];
  const sharp = 440 * 2 ** (30 / 1200);
  for (let t = 0; t <= 400; t += 20) {
    const out = practiceLogFeed(state, { time: t, hz: sharp, level: 0.2 }, ctx);
    state = out.state;
    entries.push(...out.entries);
  }
  for (let t = 420; t <= 520; t += 20) {
    const out = practiceLogFeed(state, { time: t, hz: null, level: 0 }, null);
    state = out.state;
    entries.push(...out.entries);
  }
  assert.equal(entries.length, 1);
  assert.equal(entries[0].expected, 'A');
  assert.ok(Math.abs(entries[0].cents - 30) < 0.5);
  assert.equal(entries[0].level, 0.2);
  assert.deepEqual(summarizePractice(entries), [{ expected: 'A', count: 1, medianCents: entries[0].cents }]);
});

test('notes played while nothing was expected are not logged', () => {
  let state = createPracticeLog();
  const entries = [];
  for (let t = 0; t <= 400; t += 20) {
    const out = practiceLogFeed(state, { time: t, hz: 440, level: 0.2 }, null);
    state = out.state;
    entries.push(...out.entries);
  }
  for (let t = 420; t <= 520; t += 20) {
    const out = practiceLogFeed(state, { time: t, hz: null, level: 0 }, null);
    state = out.state;
    entries.push(...out.entries);
  }
  assert.equal(entries.length, 0);
});
