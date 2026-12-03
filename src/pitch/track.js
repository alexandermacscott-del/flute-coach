// Turns raw frames into steady pitch events. Shared by the live listener and
// recorded-clip analysis so both judge notes the same way. Pure.

import { detectPitch, rms } from './yin.js';

export const FRAME_SIZE = 2048;
// Laptop mics with gain control off pick up a flute at -40 to -55 dBFS, so the
// silence gate sits low; the clarity check keeps room noise from counting.
export const MIN_LEVEL = 0.002; // about -54 dBFS; quieter frames count as silence
export const MIN_CLARITY = 0.6; // breathy bamboo tone rarely gets above 0.8
const LOWPASS_HZ = 2200; // flute fundamentals sit below this; breath hiss mostly above

/** Median of the last n estimates; silence clears the history. */
export function createSmoother(n = 5) {
  const history = [];
  return (hz) => {
    if (hz == null) {
      history.length = 0;
      return null;
    }
    history.push(hz);
    if (history.length > n) history.shift();
    const sorted = [...history].sort((a, b) => a - b);
    return sorted[sorted.length >> 1];
  };
}

/** One frame -> { hz, level }. hz is null for silence or unclear sound. */
export function analyseFrame(samples, sampleRate, smoother) {
  const level = rms(samples);
  if (level < MIN_LEVEL) return { hz: smoother(null), level };
  const pitch = detectPitch(lowpass(samples, sampleRate), sampleRate);
  const hz = pitch && pitch.clarity >= MIN_CLARITY ? pitch.hz : null;
  return { hz: smoother(hz), level };
}

// Two one-pole low-pass passes: cheap, and enough to take the edge off breath noise.
function lowpass(samples, sampleRate) {
  const a = Math.exp((-2 * Math.PI * LOWPASS_HZ) / sampleRate);
  const out = Float32Array.from(samples);
  for (let pass = 0; pass < 2; pass++) {
    let y = out[0];
    for (let i = 0; i < out.length; i++) out[i] = y = (1 - a) * out[i] + a * y;
  }
  return out;
}

/** Whole recording -> pitch events every hop samples, time in ms. */
export function pitchTrack(samples, sampleRate, { frameSize = FRAME_SIZE, hop = 1024 } = {}) {
  const smoother = createSmoother();
  const events = [];
  for (let start = 0; start + frameSize <= samples.length; start += hop) {
    const frame = samples.subarray(start, start + frameSize);
    events.push({ time: ((start + frameSize) / sampleRate) * 1000, ...analyseFrame(frame, sampleRate, smoother) });
  }
  return events;
}

/** Median pitch of the steadiest stretch of a recording, for calibration. */
export function steadyPitch(events, { minFrames = 6 } = {}) {
  const voiced = events.map((e) => e.hz).filter((hz) => hz != null);
  if (voiced.length < minFrames) return null;
  // Drop the attack and release, keep the middle of the note.
  const trim = Math.floor(voiced.length / 4);
  const middle = voiced.slice(trim, voiced.length - trim).sort((a, b) => a - b);
  return middle[middle.length >> 1];
}
