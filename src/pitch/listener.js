// Live microphone listener. Calls onPitch({ time, hz, level }) about 40 times a second.

import { FRAME_SIZE, analyseFrame, createSmoother } from './track.js';

/** Older iPhones (Safari before 14.5) only have the prefixed name. */
export function newAudioContext() {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  return new Ctx();
}

/**
 * @param onState optional, called with the audio state: "running" once sound
 *   flows, "suspended" (or "interrupted" on iPhone, e.g. after a phone call or
 *   switching apps) while the browser waits for a tap before allowing audio,
 *   and "ended" when the browser has switched the microphone off for good
 *   (iPhones do this when the page goes to the background).
 */
export async function startListening(onPitch, onState = () => {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-microphone-api');
  const stream = await navigator.mediaDevices.getUserMedia({
    // Flute tone is what we want to measure, so switch off voice processing.
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = newAudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = FRAME_SIZE;
  source.connect(analyser);

  // Some browsers start audio paused until the page is tapped once, and
  // iPhones pause it again after a call or a trip to another app. Whenever it
  // is paused, the next tap or key press anywhere starts it again.
  const resume = () => ctx.resume().catch(() => {});
  const armResume = () => {
    document.addEventListener('pointerdown', resume, { once: true });
    document.addEventListener('keydown', resume, { once: true });
  };
  ctx.onstatechange = () => {
    if (ctx.state !== 'running' && ctx.state !== 'closed') armResume();
    onState(ctx.state);
  };
  if (ctx.state !== 'running') armResume();
  onState(ctx.state);

  // Coming back to the page: try to restart audio without a tap, and report
  // a microphone the browser has switched off so the app can ask for it again.
  const track = stream.getAudioTracks()[0];
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    if (track?.readyState === 'ended') onState('ended');
    else if (ctx.state !== 'running') resume();
  };
  document.addEventListener('visibilitychange', onVisible);
  if (track) track.onended = () => document.visibilityState === 'visible' && onState('ended');

  const frame = new Float32Array(FRAME_SIZE);
  const smoother = createSmoother(3); // a short smoother: steadier pitch without lagging behind
  const analyse = () => {
    analyser.getFloatTimeDomainData(frame);
    onPitch({ time: performance.now(), ...analyseFrame(frame, ctx.sampleRate, smoother) });
  };
  // Driven by the audio clock, not screen refreshes: browsers stop screen
  // refreshes when the window is covered or minimised, which would stop the
  // listening too. The processor outputs silence; it only ticks.
  let rafId = 0;
  let ticker = null;
  if (ctx.createScriptProcessor) {
    // Ticks that pile up while the page is busy (drawing the sheet, saving)
    // are merged into one: the analyser always holds the newest sound, so
    // working through old ticks would only make the app fall behind.
    // A message port, not setTimeout: timers are slowed down in covered windows.
    let due = false;
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      due = false;
      analyse();
    };
    ticker = ctx.createScriptProcessor(1024, 1, 1);
    ticker.onaudioprocess = () => {
      if (due) return;
      due = true;
      channel.port2.postMessage(0);
    };
    source.connect(ticker);
    ticker.connect(ctx.destination);
  } else {
    const tick = () => {
      analyse();
      rafId = requestAnimationFrame(tick);
    };
    tick();
  }

  return {
    /** Start audio that the browser held back until a tap. Call from a click. */
    resume: () => ctx.resume(),
    stop() {
      cancelAnimationFrame(rafId);
      if (ticker) {
        ticker.onaudioprocess = null;
        ticker.disconnect();
      }
      document.removeEventListener('pointerdown', resume);
      document.removeEventListener('keydown', resume);
      document.removeEventListener('visibilitychange', onVisible);
      if (track) track.onended = null;
      ctx.onstatechange = null;
      stream.getTracks().forEach((t) => t.stop());
      ctx.close();
    },
  };
}

/** Decode an uploaded recording to mono samples. */
export async function decodeRecording(file) {
  const ctx = newAudioContext();
  try {
    const audio = await ctx.decodeAudioData(await file.arrayBuffer());
    return { samples: audio.getChannelData(0), sampleRate: audio.sampleRate };
  } finally {
    ctx.close();
  }
}
