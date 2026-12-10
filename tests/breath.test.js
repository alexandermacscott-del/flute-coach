import test from 'node:test';
import assert from 'node:assert/strict';
import { breathAdjust, breathFeed, breathFromHistory, createBreath } from '../src/breath.js';

test('a player a half step sharp is followed, and slips are left out', () => {
  let s = createBreath();
  for (const c of [95, 110, 88, -200, 105, 300, 92]) s = breathFeed(s, c);
  assert.ok(s.offsetCents > 85 && s.offsetCents < 110, String(s.offsetCents));
  const heard = breathAdjust(s, 440 * 2 ** (s.offsetCents / 1200));
  assert.ok(Math.abs(heard - 440) < 0.01);
});

test('history from a practice log gives the adjustment at once', () => {
  const s = breathFromHistory([-143, 125, -135, 41, 75, 108, 80, 83, 84, 111, 106, 106, 380, 107, 122]);
  assert.ok(s.offsetCents > 80 && s.offsetCents < 115, String(s.offsetCents));
});

test('no history: no adjustment', () => {
  assert.equal(breathFromHistory([]).offsetCents, 0);
  assert.equal(breathAdjust(createBreath(), 440), 440);
  assert.equal(breathAdjust(createBreath(), null), null);
});

test('an in-tune player stays near zero', () => {
  let s = createBreath();
  for (const c of [5, -8, 3, 10, -2, 0, 4]) s = breathFeed(s, c);
  assert.ok(Math.abs(s.offsetCents) < 6);
});
