// Gama's two flutes, from tuner readings on 2026-10-26. The octave was not
// read, so calibrating the all-covered fingering corrects it.
//   Flute 1: all covered B, all open A#  -> standard major pattern in B.
//   Flute 2: all covered F#, all open E  -> all-open is a whole tone (10 steps) up.
// Lessons use Flute 1 (Gama, 2026-11-06).

import { parseNoteName } from './music.js';

export const STARTER_FLUTES = [
  { name: 'Flute 1', homeMidi: parseNoteName('B4'), color: 'jade', isDefault: true },
  { name: 'Flute 2', homeMidi: parseNoteName('F#4'), color: 'clay', steps: { f7: 10 } },
];
