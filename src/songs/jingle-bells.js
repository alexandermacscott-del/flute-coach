// "Jingle Bells" chorus, James Lord Pierpont, 1857. Public domain.
// step = semitones above the song's home note (do = 0, re = 2, mi = 4, fa = 5, so = 7).
// beats in 4/4 time.

const LINE_JINGLE = [
  [4, 1, 'Jin'], [4, 1, 'gle'], [4, 2, 'bells,'],
  [4, 1, 'jin'], [4, 1, 'gle'], [4, 2, 'bells,'],
  [4, 1, 'jin'], [7, 1, 'gle'], [0, 1.5, 'all'], [2, 0.5, 'the'],
  [4, 4, 'way!'],
];

const LINE_SLEIGH_HEY = [
  [5, 1, 'Oh'], [5, 1, 'what'], [5, 1.5, 'fun'], [5, 0.5, 'it'],
  [5, 1, 'is'], [4, 1, 'to'], [4, 1, 'ride'], [4, 0.5, 'in'], [4, 0.5, 'a'],
  [4, 1, 'one'], [2, 1, 'horse'], [2, 1, 'o'], [4, 1, 'pen'],
  [2, 2, 'sleigh,'], [7, 2, 'hey!'],
];

const LINE_SLEIGH_END = [
  [5, 1, 'Oh'], [5, 1, 'what'], [5, 1.5, 'fun'], [5, 0.5, 'it'],
  [5, 1, 'is'], [4, 1, 'to'], [4, 1, 'ride'], [4, 0.5, 'in'], [4, 0.5, 'a'],
  [7, 1, 'one'], [7, 1, 'horse'], [5, 1, 'o'], [2, 1, 'pen'],
  [0, 4, 'sleigh!'],
];

export const JINGLE_BELLS = Object.freeze({
  id: 'jingle-bells',
  title: 'Jingle Bells',
  credit: 'James Lord Pierpont, 1857 (public domain)',
  beatsPerBar: 4,
  notes: [LINE_JINGLE, LINE_SLEIGH_HEY, LINE_JINGLE, LINE_SLEIGH_END].flatMap((line, lineIndex) =>
    line.map(([step, beats, lyric]) => ({ step, beats, lyric, line: lineIndex })),
  ),
});

/** Warm-up: the five notes Jingle Bells uses, up and back down. */
export const WARM_UP = Object.freeze({
  id: 'warm-up',
  title: 'Warm-up: Do to So',
  credit: '',
  beatsPerBar: 4,
  notes: [0, 2, 4, 5, 7, 5, 4, 2, 0].map((step) => ({ step, beats: 2, lyric: '', line: 0 })),
});

export const PIECES = [WARM_UP, JINGLE_BELLS];
