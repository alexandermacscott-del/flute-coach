// Tune a flute to how its player really blows. The practice log (see
// practice-log.js) holds every note played against the note the app
// expected. A comfortable breath can play every note well sharp (Gama's
// Flute 2 played about a semitone high, 2026-12-06), so:
//   1. the whole flute's shift is the median of all its notes,
//   2. each fingering's own pitch is the median of its notes near that shift
//      (notes far from it were a different note or a slip, not this one),
//   3. that pitch becomes the fingering's taught pitch. Steps (which note of
//      the scale each fingering is) are kept, so songs still fit the same way.
// Pure: returns a new flute plus what changed.

import { fingeringHz, findFingering } from './flutes.js';
import { centsBetween } from './music.js';

export const TUNE_DEFAULTS = {
  minCount: 3, // a fingering needs this many logged notes near the shift before it is retuned
  maxShiftCents: 250, // notes further off than this say nothing about the flute's shift
  nearShiftCents: 100, // a fingering's notes must lie this close to the flute's shift
  minChangeCents: 5, // smaller corrections are noise
};

/**
 * @param flute the flute to retune
 * @param entries practice log entries ({ flute, holes, expectedHz, cents })
 * @returns { flute, shiftCents, changes: [{ fingeringId, holes, count, fromHz, toHz, cents }] }
 */
export function tuneFromPractice(flute, entries, options = {}) {
  const o = { ...TUNE_DEFAULTS, ...options };
  // Every note as cents from what its fingering is expected to play now.
  const played = [];
  for (const e of entries) {
    if (e.flute != null && e.flute !== flute.name) continue;
    if (!e.holes || !(e.expectedHz > 0) || !Number.isFinite(e.cents)) continue;
    const fingering = findFingering(flute, e.holes.replace('+', '').split('').map(Number), e.holes.endsWith('+'));
    if (!fingering) continue;
    const hz = e.expectedHz * 2 ** (e.cents / 1200);
    const off = tuneFoldCents(centsBetween(hz, fingeringHz(flute, fingering)));
    if (Math.abs(off) <= o.maxShiftCents) played.push({ fingering, off });
  }
  if (played.length === 0) return { flute, shiftCents: 0, changes: [] };
  const shiftCents = tuneMedian(played.map((p) => p.off));

  const updates = new Map();
  for (const fingering of flute.fingerings) {
    const offs = played
      .filter((p) => p.fingering === fingering && Math.abs(p.off - shiftCents) <= o.nearShiftCents)
      .map((p) => p.off);
    if (offs.length < o.minCount) continue;
    const cents = tuneMedian(offs);
    if (Math.abs(cents) >= o.minChangeCents) updates.set(fingering.id, { count: offs.length, cents });
  }
  if (updates.size === 0) return { flute, shiftCents: Math.round(shiftCents), changes: [] };

  const changes = [];
  const fingerings = flute.fingerings.map((f) => {
    const u = updates.get(f.id);
    if (!u) return f;
    const fromHz = fingeringHz(flute, f);
    const toHz = fromHz * 2 ** (u.cents / 1200);
    changes.push({ fingeringId: f.id, holes: f.holes.join('') + (f.overblow ? '+' : ''), count: u.count, fromHz, toHz, cents: Math.round(u.cents) });
    return { ...f, hz: toHz };
  });
  // Untaught fingerings move with the whole flute, so they stay in step with the rest.
  const homeMidi = Math.round(flute.homeMidi + shiftCents / 100);
  const tuned = { ...flute, homeMidi, fingerings, updatedAt: Date.now() };
  // Never let a retune swap the order of two notes: the scale must still go up.
  const byStep = [...tuned.fingerings].sort((a, b) => a.step - b.step);
  for (let i = 1; i < byStep.length; i++) {
    if (byStep[i].step > byStep[i - 1].step && fingeringHz(tuned, byStep[i]) <= fingeringHz(tuned, byStep[i - 1])) {
      return { flute, shiftCents: Math.round(shiftCents), changes: [] };
    }
  }
  return { flute: tuned, shiftCents: Math.round(shiftCents), changes };
}

function tuneFoldCents(cents) {
  return cents - 1200 * Math.round(cents / 1200);
}

function tuneMedian(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
