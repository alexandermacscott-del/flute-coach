// Tune a flute to how its player really blows. The practice log (see
// practice-log.js) holds every note played against the note the app
// expected. For each fingering played often enough, the pitch the player
// actually makes (median, folded to that fingering's octave) becomes the
// fingering's taught pitch, so the app stops calling a comfortable breath
// sharp. Pure: returns a new flute plus what changed.

import { findFingering, fingeringHz, recordCalibration } from './flutes.js';
import { centsBetween } from './music.js';

export const TUNE_DEFAULTS = {
  minCount: 3, // a fingering needs this many logged notes before it is retuned
  maxCents: 150, // notes further off than this were a different note, not this one out of tune
  minChangeCents: 5, // smaller corrections are noise
};

/**
 * @param flute the flute to retune
 * @param entries practice log entries ({ flute, holes, expectedHz, cents })
 * @returns { flute, changes: [{ fingeringId, holes, count, fromHz, toHz, cents }] }
 */
export function tuneFromPractice(flute, entries, options = {}) {
  const o = { ...TUNE_DEFAULTS, ...options };
  const byHoles = new Map();
  for (const e of entries) {
    if (e.flute != null && e.flute !== flute.name) continue;
    if (!e.holes || !(e.expectedHz > 0) || !Number.isFinite(e.cents) || Math.abs(e.cents) > o.maxCents) continue;
    if (!byHoles.has(e.holes)) byHoles.set(e.holes, []);
    byHoles.get(e.holes).push(e);
  }

  let tuned = flute;
  const changes = [];
  for (const [holes, list] of byHoles) {
    if (list.length < o.minCount) continue;
    const overblow = holes.endsWith('+');
    const fingering = findFingering(tuned, holes.replace('+', '').split('').map(Number), overblow);
    if (!fingering) continue;
    const fromHz = fingeringHz(tuned, fingering);
    // Each note's played pitch, as cents from what this fingering is expected to play now.
    const offsets = list
      .map((e) => tuneFoldCents(centsBetween(e.expectedHz * 2 ** (e.cents / 1200), fromHz)))
      .sort((a, b) => a - b);
    const cents = tuneMedian(offsets);
    if (Math.abs(cents) < o.minChangeCents) continue;
    const toHz = fromHz * 2 ** (cents / 1200);
    const next = recordCalibration(tuned, fingering.id, toHz);
    // Never let a retune turn one note into another: keep every fingering's step.
    const stepsKept = next.fingerings.every((f) => f.step === tuned.fingerings.find((g) => g.id === f.id)?.step);
    if (!stepsKept) continue;
    tuned = next;
    changes.push({ fingeringId: fingering.id, holes, count: list.length, fromHz, toHz, cents: Math.round(cents) });
  }
  return { flute: tuned, changes };
}

function tuneFoldCents(cents) {
  return cents - 1200 * Math.round(cents / 1200);
}

function tuneMedian(sorted) {
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
