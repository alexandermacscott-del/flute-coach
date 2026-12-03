// Soft flute-like tone for "Hear it". Must be started from a click (browser rule).

let ctx = null;

function audioContext() {
  ctx ??= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume().catch(() => {}); // iPhones can also be "interrupted"
  return ctx;
}

/** Schedule one note; returns when it ends (AudioContext seconds). */
export function playTone(hz, seconds, startAt = null, destination = null) {
  const ac = audioContext();
  const t0 = startAt ?? ac.currentTime + 0.02;
  const t1 = t0 + seconds;

  const out = ac.createGain();
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(0.22, t0 + 0.06);
  out.gain.setValueAtTime(0.22, Math.max(t0 + 0.06, t1 - 0.08));
  out.gain.linearRampToValueAtTime(0, t1);
  out.connect(destination ?? ac.destination);

  // Fundamental plus a quiet octave gives a breathy, flute-like colour.
  const partials = [
    { ratio: 1, gain: 1 },
    { ratio: 2, gain: 0.12 },
    { ratio: 3, gain: 0.04 },
  ];
  const vibrato = ac.createOscillator();
  vibrato.frequency.value = 5;
  const vibratoDepth = ac.createGain();
  vibratoDepth.gain.setValueAtTime(0, t0);
  vibratoDepth.gain.linearRampToValueAtTime(hz * 0.004, t0 + Math.min(0.4, seconds));
  vibrato.connect(vibratoDepth);

  for (const p of partials) {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = hz * p.ratio;
    vibratoDepth.connect(osc.frequency);
    const g = ac.createGain();
    g.gain.value = p.gain;
    osc.connect(g).connect(out);
    osc.start(t0);
    osc.stop(t1 + 0.05);
  }
  vibrato.start(t0);
  vibrato.stop(t1 + 0.05);
  return t1;
}

/**
 * Play notes [{ targetHz, beats }] at a tempo. onNote(i) fires as each starts.
 * Returns a stop() function.
 */
export function playSequence(notes, bpm, onNote = () => {}) {
  const ac = audioContext();
  const beat = 60 / bpm;
  let t = ac.currentTime + 0.1;
  const timers = [];
  const bus = ac.createGain();
  bus.connect(ac.destination);
  notes.forEach((note, i) => {
    const length = note.beats * beat;
    playTone(note.targetHz, length * 0.92, t, bus);
    timers.push(setTimeout(() => onNote(i), (t - ac.currentTime) * 1000));
    t += length;
  });
  timers.push(setTimeout(() => onNote(-1), (t - ac.currentTime) * 1000));
  return () => {
    timers.forEach(clearTimeout);
    bus.disconnect();
  };
}
