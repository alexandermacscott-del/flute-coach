// Turns "heard X, wanted Y" into a plain-words hint for a beginner. Pure.

import { centsBetween } from './music.js';

const OCTAVE_WINDOW = 60; // cents either side of exactly one octave
const CLOSE_WINDOW = 50; // mi and fa are only 100 cents apart, so "almost" must stay under half that

/**
 * @param heardName optional name of the note the student actually played,
 *   e.g. "Mi", used to make the "wrong note" hint concrete.
 */
export function hintFor(hz, targetHz, heardName = null) {
  const cents = centsBetween(hz, targetHz);
  if (Math.abs(cents - 1200) <= OCTAVE_WINDOW) {
    return { kind: 'octave-high', text: 'Right holes, but too high. Blow softer and slower.' };
  }
  if (Math.abs(cents + 1200) <= OCTAVE_WINDOW) {
    return { kind: 'octave-low', text: 'Right holes, but too low. Blow a little faster.' };
  }
  if (Math.abs(cents) <= CLOSE_WINDOW) {
    return cents > 0
      ? { kind: 'sharp', text: 'Almost. A little high: blow a touch softer.' }
      : { kind: 'flat', text: 'Almost. A little low: blow a touch harder and check every hole is sealed.' };
  }
  const heard = heardName ? `That sounded like ${heardName}. ` : '';
  return { kind: 'wrong', text: `${heard}Check the holes in the picture and press each finger flat.` };
}
