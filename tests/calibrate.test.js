import test from 'node:test';
import assert from 'node:assert/strict';
import { captureFeed, createCapture } from '../src/calibrate.js';

function run(events) {
  let capture = createCapture();
  let last = null;
  for (const e of events) {
    last = captureFeed(capture, e);
    capture = last.capture;
    if (last.hz) return last;
  }
  return last;
}

test('a steady one-second note is captured at its pitch', () => {
  const events = Array.from({ length: 60 }, (_, i) => ({ time: i * 20, hz: 440 + (i % 2 ? 1 : -1) }));
  const result = run(events);
  assert.ok(result.hz);
  assert.ok(Math.abs(result.hz - 440) <= 1);
});

test('silence restarts the count', () => {
  const events = [
    ...Array.from({ length: 40 }, (_, i) => ({ time: i * 20, hz: 440 })),
    { time: 820, hz: null },
    ...Array.from({ length: 40 }, (_, i) => ({ time: 840 + i * 20, hz: 440 })),
  ];
  const result = run(events);
  assert.equal(result.hz, null);
  assert.ok(result.progress < 1);
});

test('a jump to a different note restarts the count', () => {
  const events = [
    ...Array.from({ length: 30 }, (_, i) => ({ time: i * 20, hz: 440 })),
    ...Array.from({ length: 30 }, (_, i) => ({ time: 600 + i * 20, hz: 494 })),
  ];
  const result = run(events);
  assert.equal(result.hz, null);
});
