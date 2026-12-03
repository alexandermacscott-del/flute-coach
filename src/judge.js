// Judges one played note against the note the song expects. Pure.
//
//   right  within the note's tolerance, in any octave        green
//   flat   the expected note but low, up to OFF_LIMIT cents   red
//   sharp  the expected note but high                         turquoise
//   low    a different note below                             red
//   high   a different note above                             turquoise
//   missed nothing was played for it (set by performance.js)  grey

import { hzToMidi, midiName, pitchClassCents } from './music.js';

export const OFF_LIMIT = 150; // further than this from the expected note is a different note
const DEFAULT_TOLERANCE = 40;

export const VERDICT_COLOUR = { right: 'green', flat: 'red', low: 'red', sharp: 'turquoise', high: 'turquoise', missed: 'grey' };

/**
 * @param hz the played note's pitch
 * @param expected a fitted note { targetHz, toleranceCents? }
 * @param otherHz pitches of the other notes the flute can play; a played note
 *   closer to one of them than to the expected note is a different note, not an out-of-tune one
 * @returns { kind, cents, heard } heard = letter name of what was played, e.g. "G#"
 */
export function judgeNote(hz, expected, otherHz = []) {
  const cents = pitchClassCents(hz, expected.targetHz);
  const tolerance = expected.toleranceCents ?? DEFAULT_TOLERANCE;
  const heard = letterName(hz);
  if (Math.abs(cents) <= tolerance) return { kind: 'right', cents, heard };
  const nearOther = otherHz.some((other) => {
    const fromOther = Math.abs(pitchClassCents(hz, other));
    return Math.abs(pitchClassCents(other, expected.targetHz)) > 1 && fromOther < Math.abs(cents);
  });
  if (Math.abs(cents) <= OFF_LIMIT && !nearOther) return { kind: cents < 0 ? 'flat' : 'sharp', cents, heard };
  return { kind: cents < 0 ? 'low' : 'high', cents, heard };
}

/** "A#" for a pitch, without the octave. */
export function letterName(hz) {
  return midiName(Math.round(hzToMidi(hz))).replace(/-?\d+$/, '');
}
