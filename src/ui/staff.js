// Draws song notes on a treble staff as SVG strings, with the words under the
// notes. Each note is a <g class="syl" data-index> so the page can colour the
// current note and the judged notes with CSS, the same way as before.

import { hzToMidi } from '../music.js';
import { FLAT_POSITIONS, SHARP_POSITIONS, keySignature, noteShape, spellNote, tonicPitchClass, writtenShift } from '../notation.js';
import { letterName } from '../judge.js';

const STEP_Y = 5; // half a staff space
const BOTTOM_LINE_Y = 74; // E4 (position 0)
const HEIGHT = 128;
const LYRIC_Y = 108;
const VERDICT_Y = 122;
const LETTER_Y = 16;
const CLEF_W = 34;
const KEY_ACC_W = 9;
const NOTE_MIN_W = 26;
const LYRIC_CHAR_W = 6.6;
const BAR_GAP = 8;
const STEM = 30;

const yOf = (position) => BOTTOM_LINE_Y - position * STEP_Y;

/**
 * Everything the staff needs about a song, worked out once per fit.
 * @param notes fitted notes { step, beats, lyric, line, index, targetHz }
 */
export function staffInfo(notes, beatsPerBar = 4) {
  if (notes.length === 0) return { notes: [], tonicPc: 0, shift: 0, beatsPerBar, key: keySignature(0) };
  const midis = notes.map((n) => Math.round(hzToMidi(n.targetHz)));
  const tonicPc = tonicPitchClass(notes[0], midis[0]);
  const shift = writtenShift(midis);
  let beat = 0;
  const placed = notes.map((note, i) => {
    const spelled = spellNote(midis[i] + shift, tonicPc);
    const start = beat;
    beat += note.beats;
    const endsBar = Math.abs(beat / beatsPerBar - Math.round(beat / beatsPerBar)) < 1e-6;
    const textW = Math.max((note.lyric ?? '').length, 2) * LYRIC_CHAR_W + 6;
    const width = Math.max(NOTE_MIN_W, textW) + (spelled.accidental ? 10 : 0) + (endsBar ? BAR_GAP : 0);
    return { note, spelled, shape: noteShape(note.beats), start, endsBar, width };
  });
  return { notes: placed, tonicPc, shift, beatsPerBar, key: keySignature(tonicPc) };
}

function headerWidth(info) {
  return 6 + CLEF_W + Math.abs(info.key.count) * KEY_ACC_W + 8;
}

/**
 * Split the song into staff rows that fit maxWidth, breaking at song lines
 * and, inside a long line, at bar lines.
 * @returns arrays of placed notes, one per row
 */
export function layoutRows(info, maxWidth) {
  // Group notes into bars; a song line always ends a bar.
  const bars = [];
  info.notes.forEach((p, i) => {
    const last = bars.at(-1);
    const previous = info.notes[i - 1];
    if (!last || previous.endsBar || previous.note.line !== p.note.line) bars.push([p]);
    else last.push(p);
  });
  const rows = [];
  let width = 0;
  for (const bar of bars) {
    const barWidth = bar.reduce((sum, p) => sum + p.width, 0);
    const row = rows.at(-1);
    const sameLine = row && row.at(-1).note.line === bar[0].note.line;
    if (row && sameLine && width + barWidth <= maxWidth) {
      row.push(...bar);
      width += barWidth;
    } else {
      rows.push([...bar]);
      width = headerWidth(info) + barWidth;
    }
  }
  return rows;
}

/** One staff row as an SVG string. */
export function staffRowSvg(info, row, { label = 'Music' } = {}) {
  const parts = [];
  const header = headerWidth(info);
  const width = header + row.reduce((sum, p) => sum + p.width, 0) + 4;

  for (let pos = 0; pos <= 8; pos += 2) {
    parts.push(`<line class="staff-line" x1="4" y1="${yOf(pos)}" x2="${width - 2}" y2="${yOf(pos)}"/>`);
  }
  parts.push(`<text class="clef" x="8" y="${yOf(2)}">&#x1D11E;</text>`);
  const positions = info.key.count >= 0 ? SHARP_POSITIONS : FLAT_POSITIONS;
  const glyph = info.key.count >= 0 ? '&#x266F;' : '&#x266D;';
  for (let k = 0; k < Math.abs(info.key.count); k++) {
    parts.push(`<text class="key-acc" x="${6 + CLEF_W + k * KEY_ACC_W}" y="${yOf(positions[k]) + 4}">${glyph}</text>`);
  }

  let x = header;
  for (const p of row) {
    parts.push(noteSvg(p, x));
    x += p.width;
    if (p.endsBar) parts.push(`<line class="bar-line" x1="${x - BAR_GAP / 2}" y1="${yOf(8)}" x2="${x - BAR_GAP / 2}" y2="${yOf(0)}"/>`);
  }
  const shiftNote = info.shift ? `<text class="octave-note" x="${width - 4}" y="${LETTER_Y - 4}">${info.shift < 0 ? 'sounds higher than written' : 'sounds lower than written'}</text>` : '';
  return `<svg class="staff" viewBox="0 0 ${width} ${HEIGHT}" width="${width}" height="${HEIGHT}" role="img" aria-label="${label}">${parts.join('')}${shiftNote}</svg>`;
}

function noteSvg(p, x0) {
  const { note, spelled, shape } = p;
  const body = p.width - (p.endsBar ? BAR_GAP : 0);
  const cx = x0 + body / 2 + (spelled.accidental ? 5 : 0);
  const cy = yOf(spelled.position);
  const parts = [`<rect class="hl" x="${x0 + 1}" y="2" width="${body - 2}" height="${HEIGHT - 4}" rx="6"/>`];

  // Ledger lines below and above the staff.
  for (let pos = -2; pos >= spelled.position; pos -= 2) parts.push(ledger(cx, pos));
  for (let pos = 10; pos <= spelled.position; pos += 2) parts.push(ledger(cx, pos));

  if (spelled.accidental) {
    const sign = { '#': '&#x266F;', b: '&#x266D;', n: '&#x266E;' }[spelled.accidental];
    parts.push(`<text class="acc" x="${cx - 15}" y="${cy + 5}">${sign}</text>`);
  }
  const head = shape.head === 'filled' ? 'head' : 'head hollow';
  parts.push(`<ellipse class="${head}" cx="${cx}" cy="${cy}" rx="6.2" ry="4.4" transform="rotate(-20 ${cx} ${cy})"/>`);
  if (shape.dotted) parts.push(`<circle class="dot" cx="${cx + 10}" cy="${cy - (spelled.position % 2 === 0 ? 3 : 0)}" r="1.8"/>`);
  if (shape.stem) {
    const up = spelled.position < 4;
    const sx = up ? cx + 5.6 : cx - 5.6;
    const tip = up ? cy - STEM : cy + STEM;
    parts.push(`<line class="stem" x1="${sx}" y1="${cy}" x2="${sx}" y2="${tip}"/>`);
    for (let f = 0; f < shape.flags; f++) {
      const fy = tip + (up ? f * 7 : -f * 7);
      parts.push(up
        ? `<path class="flag" d="M${sx} ${fy} q 2 7 9 10 q -4 -2 -9 -5 z"/>`
        : `<path class="flag" d="M${sx} ${fy} q 2 -7 9 -10 q -4 2 -9 5 z"/>`);
    }
  }
  parts.push(
    `<text class="letter" x="${cx}" y="${LETTER_Y}">${letterName(note.targetHz)}</text>`,
    `<text class="lyric" x="${cx}" y="${LYRIC_Y}">${escapeText(note.lyric ?? '')}</text>`,
    `<text class="syl-verdict" x="${cx}" y="${VERDICT_Y}"></text>`,
  );
  return `<g class="syl" data-index="${note.index}" role="button" tabindex="0" aria-label="${escapeText(note.lyric || letterName(note.targetHz))}">${parts.join('')}</g>`;
}

function ledger(cx, pos) {
  return `<line class="ledger" x1="${cx - 10}" y1="${yOf(pos)}" x2="${cx + 10}" y2="${yOf(pos)}"/>`;
}

function escapeText(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
