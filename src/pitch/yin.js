// YIN pitch estimation (de Cheveigné & Kawahara, 2002) for one frame of audio.
// Pure: takes samples, returns { hz, clarity } or null when no clear pitch.

export const DEFAULTS = {
  minHz: 200, // below the lowest note of common bamboo flutes
  maxHz: 2600, // above the overblown octave of small flutes
  threshold: 0.15, // first dip under this wins, which avoids octave-low errors
  maxAperiodicity: 0.4, // give up when even the best dip is this noisy (MIN_CLARITY applies after)
};

export function detectPitch(samples, sampleRate, options = {}) {
  const { minHz, maxHz, threshold, maxAperiodicity } = { ...DEFAULTS, ...options };
  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauMax = Math.min(Math.ceil(sampleRate / minHz), Math.floor(samples.length / 2));
  if (tauMax <= tauMin) return null;

  const cmnd = cumulativeMeanNormalizedDifference(samples, tauMax);

  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau === -1) {
    tau = tauMin;
    for (let t = tauMin + 1; t <= tauMax; t++) if (cmnd[t] < cmnd[tau]) tau = t;
    if (cmnd[tau] > maxAperiodicity) return null;
  }

  return { hz: sampleRate / refineTau(cmnd, tau, tauMax), clarity: 1 - cmnd[tau] };
}

export function rms(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

function cumulativeMeanNormalizedDifference(samples, tauMax) {
  const width = samples.length - tauMax;
  const cmnd = new Float32Array(tauMax + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let diff = 0;
    for (let i = 0; i < width; i++) {
      const d = samples[i] - samples[i + tau];
      diff += d * d;
    }
    running += diff;
    cmnd[tau] = running === 0 ? 1 : (diff * tau) / running;
  }
  return cmnd;
}

// Parabolic interpolation around the dip for sub-sample accuracy.
function refineTau(cmnd, tau, tauMax) {
  if (tau <= 1 || tau >= tauMax) return tau;
  const a = cmnd[tau - 1];
  const b = cmnd[tau];
  const c = cmnd[tau + 1];
  const denom = a - 2 * b + c;
  return denom === 0 ? tau : tau + (a - c) / (2 * denom);
}
