// Live calibration capture: waits until the student holds one steady pitch
// long enough, then returns its median. Pure.

import { centsBetween } from './music.js';

export const CAPTURE_DEFAULTS = { holdMs: 1000, steadyCents: 25 };

export function createCapture(options = {}) {
  return { options: { ...CAPTURE_DEFAULTS, ...options }, samples: [] };
}

/**
 * @returns { capture, progress (0-1), hz (number when captured, else null) }
 */
export function captureFeed(capture, event) {
  const { holdMs, steadyCents } = capture.options;
  if (event.hz == null) return { capture: { ...capture, samples: [] }, progress: 0, hz: null };

  let samples = [...capture.samples, { time: event.time, hz: event.hz }];
  const centre = median(samples.map((s) => s.hz));
  if (Math.abs(centsBetween(event.hz, centre)) > steadyCents) samples = [{ time: event.time, hz: event.hz }];

  const progress = Math.min(1, (event.time - samples[0].time) / holdMs);
  const next = { ...capture, samples };
  return { capture: next, progress, hz: progress >= 1 ? median(samples.map((s) => s.hz)) : null };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}
