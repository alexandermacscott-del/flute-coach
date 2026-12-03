// Pitch maths shared by every module. All pure.

export const A4_HZ = 440;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SOLFEGE = { 0: 'Do', 2: 'Re', 4: 'Mi', 5: 'Fa', 7: 'So', 9: 'La', 11: 'Ti' };

export function hzToMidi(hz) {
  return 69 + 12 * Math.log2(hz / A4_HZ);
}

export function midiToHz(midi) {
  return A4_HZ * 2 ** ((midi - 69) / 12);
}

/** Cents from refHz up to hz (negative when hz is lower). */
export function centsBetween(hz, refHz) {
  return 1200 * Math.log2(hz / refHz);
}

/**
 * Cents from refHz to the nearest octave of hz, between -600 and 600. A
 * beginner who plays the right note an octave off (or a pitch tracker that
 * jumps an octave) still lands on the note.
 */
export function pitchClassCents(hz, refHz) {
  const cents = centsBetween(hz, refHz);
  return cents - 1200 * Math.round(cents / 1200);
}

export function midiName(midi) {
  const m = Math.round(midi);
  return NOTE_NAMES[mod12(m)] + (Math.floor(m / 12) - 1);
}

/** "G4" -> 67. Returns null for anything it cannot read. */
export function parseNoteName(name) {
  const match = /^([A-G])(#?)(-?\d)$/.exec(String(name).trim());
  if (!match) return null;
  const pc = NOTE_NAMES.indexOf(match[1] + match[2]);
  return pc + (Number(match[3]) + 1) * 12;
}

/** Do-re-mi name for semitones above the home note, or null for a chromatic step. */
export function solfege(step) {
  return SOLFEGE[mod12(step)] ?? null;
}

export function mod12(n) {
  return ((n % 12) + 12) % 12;
}
