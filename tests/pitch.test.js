import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch } from '../src/pitch/yin.js';
import { pitchTrack, steadyPitch } from '../src/pitch/track.js';
import { centsBetween } from '../src/music.js';

const SR = 48000;

function tone(hz, { seconds = 0.05, harmonics = [1], noise = 0, seed = 1 } = {}) {
  const n = Math.floor(SR * seconds);
  const out = new Float32Array(n);
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < n; i++) {
    let v = 0;
    harmonics.forEach((amp, k) => {
      v += amp * Math.sin((2 * Math.PI * hz * (k + 1) * i) / SR);
    });
    out[i] = 0.3 * v + noise * rand();
  }
  return out;
}

const FREQS = [250, 330, 392, 523.25, 784, 1046.5, 1568, 2400];

test('pure tones are detected within 5 cents', () => {
  for (const hz of FREQS) {
    const result = detectPitch(tone(hz), SR);
    assert.ok(result, `no pitch for ${hz}`);
    assert.ok(Math.abs(centsBetween(result.hz, hz)) < 5, `${hz} Hz read as ${result.hz}`);
  }
});

test('flute-like tones with harmonics and breath noise are detected within 5 cents', () => {
  for (const hz of FREQS) {
    const samples = tone(hz, { harmonics: [1, 0.35, 0.15], noise: 0.04 });
    const result = detectPitch(samples, SR);
    assert.ok(result, `no pitch for ${hz}`);
    assert.ok(Math.abs(centsBetween(result.hz, hz)) < 5, `${hz} Hz read as ${result.hz}`);
  }
});

test('a strong second harmonic does not cause an octave error', () => {
  const result = detectPitch(tone(440, { harmonics: [1, 0.9] }), SR);
  assert.ok(Math.abs(centsBetween(result.hz, 440)) < 5);
});

test('white noise gives no confident pitch', () => {
  const samples = tone(0, { harmonics: [0], noise: 0.5, seed: 7 });
  const result = detectPitch(samples, SR);
  assert.ok(result === null || result.clarity < 0.8, `noise read as ${result?.hz}`);
});

test('pitchTrack reports silence as null and a note as its pitch', () => {
  const silence = new Float32Array(SR * 0.3);
  const note = tone(587.33, { seconds: 0.6, harmonics: [1, 0.3] });
  const samples = new Float32Array(silence.length + note.length);
  samples.set(silence, 0);
  samples.set(note, silence.length);
  const events = pitchTrack(samples, SR);
  assert.equal(events[0].hz, null);
  assert.ok(Math.abs(centsBetween(steadyPitch(events), 587.33)) < 5);
});

test('steadyPitch needs enough voiced frames', () => {
  assert.equal(steadyPitch([{ hz: 440 }, { hz: null }]), null);
});

const scaled = (samples, gain) => samples.map((v) => v * gain);
const voicedNear = (events, hz) => events.filter((e) => e.hz && Math.abs(centsBetween(e.hz, hz)) < 30).length;

test('a quiet, breathy flute note (laptop mic, no gain control) is still heard', () => {
  // About -48 dBFS with breath noise roughly as loud as the second harmonic.
  const note = scaled(tone(466.16, { seconds: 1, harmonics: [1, 0.35, 0.15], noise: 0.25 }), 0.03);
  const events = pitchTrack(note, SR);
  assert.ok(voicedNear(events, 466.16) > events.length * 0.8, `${voicedNear(events, 466.16)} of ${events.length}`);
});

test('room hiss and mains hum are silence, even at the lower level gate', () => {
  let s = 3;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const hiss = Float32Array.from({ length: SR * 2 }, () => 0.05 * rand());
  const hum = Float32Array.from({ length: SR * 2 }, (_, i) => 0.02 * Math.sin((2 * Math.PI * 120 * i) / SR));
  assert.equal(pitchTrack(hiss, SR).filter((e) => e.hz).length, 0);
  assert.equal(pitchTrack(hum, SR).filter((e) => e.hz).length, 0);
});
