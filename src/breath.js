// Breath adjustment: a comfortable breath can make every note on a flute
// come out sharp (Gama's Flute 2 played about a half step high). Rather than
// wait for the student to press a button, the app keeps measuring how far off
// their played notes are from what it expected and listens that much higher
// or lower. Pure.
//
// The adjustment is the median of the most recent played notes' cents (raw,
// before any adjustment). A note far from the current adjustment was a
// different note (a slip onto the next fingering), so it is left out.

export const BREATH_DEFAULTS = {
  window: 15, // recent notes the median is taken over
  bootstrapCents: 250, // with no adjustment yet, notes this far off still count
  nearCents: 120, // afterwards, only notes this close to the adjustment count
  maxCents: 250, // never adjust further than this
};

export function createBreath(offsetCents = 0, options = {}) {
  return { options: { ...BREATH_DEFAULTS, ...options }, offsetCents: clampCents(offsetCents), recent: [] };
}

/** A played note's cents from the note the app expected, before adjustment. */
export function breathFeed(state, rawCents) {
  if (!Number.isFinite(rawCents)) return state;
  const o = state.options;
  const range = state.recent.length === 0 && state.offsetCents === 0 ? o.bootstrapCents : o.nearCents;
  if (Math.abs(rawCents - state.offsetCents) > range) return state;
  const recent = [...state.recent, rawCents].slice(-o.window);
  return { ...state, recent, offsetCents: clampCents(breathMedian(recent)) };
}

/** Start from a log of past notes (oldest first): the newest ones that agree. */
export function breathFromHistory(rawCentsList, options = {}) {
  let state = createBreath(0, options);
  // Take the shift from all of them first, so early slips don't set it.
  const usable = rawCentsList.filter((c) => Number.isFinite(c) && Math.abs(c) <= state.options.bootstrapCents);
  if (usable.length === 0) return state;
  state = { ...state, offsetCents: clampCents(breathMedian(usable.slice(-60))) };
  for (const c of rawCentsList.slice(-60)) state = breathFeed(state, c);
  return state;
}

/** The pitch the app judges: the played pitch with the breath taken out. */
export function breathAdjust(state, hz) {
  return hz == null ? hz : hz * 2 ** (-state.offsetCents / 1200);
}

function clampCents(c) {
  const max = BREATH_DEFAULTS.maxCents;
  return Math.max(-max, Math.min(max, Math.round(c * 10) / 10));
}

function breathMedian(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
