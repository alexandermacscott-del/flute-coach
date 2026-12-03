// Draws a side-blown bamboo flute with six finger holes as an SVG string.
// Covered holes are light blue, open holes black; holes that change from the
// previous note pulse.

const VIEW_W = 640;
const VIEW_H = 160;
const TUBE_Y = 62;
const TUBE_H = 46;
const MOUTH_X = 88;
const HOLE_X = [250, 300, 350, 430, 480, 530];
const HOLE_R = 18;

/**
 * @param holes six 0/1 values, hole 1 nearest the mouth
 * @param options.previous holes of the previous note, to highlight changes
 * @param options.overblow show the "blow harder" badge
 * @param options.compact smaller drawing without hand labels
 */
export function fluteSvg(holes, { previous = null, overblow = false, compact = false, label = 'Flute fingering' } = {}) {
  const parts = [];
  parts.push(
    `<rect class="tube" x="24" y="${TUBE_Y}" width="592" height="${TUBE_H}" rx="${TUBE_H / 2}"/>`,
    `<line class="node" x1="160" y1="${TUBE_Y}" x2="160" y2="${TUBE_Y + TUBE_H}"/>`,
    `<line class="node" x1="586" y1="${TUBE_Y}" x2="586" y2="${TUBE_Y + TUBE_H}"/>`,
    `<ellipse class="mouth" cx="${MOUTH_X}" cy="${TUBE_Y + TUBE_H / 2}" rx="13" ry="10"/>`,
  );
  holes.forEach((covered, i) => {
    const changed = previous && previous[i] !== covered;
    const cls = ['hole', covered ? 'covered' : 'open', changed ? 'changed' : ''].join(' ').trim();
    parts.push(
      `<circle class="${cls}" data-hole="${i}" cx="${HOLE_X[i]}" cy="${TUBE_Y + TUBE_H / 2}" r="${HOLE_R}"/>`,
      `<text class="hole-num" x="${HOLE_X[i]}" y="${TUBE_Y + TUBE_H + 28}">${i + 1}</text>`,
    );
  });
  if (!compact) {
    parts.push(
      `<text class="caption" x="${MOUTH_X}" y="${TUBE_Y - 14}">blow here</text>`,
      `<path class="bracket" d="M${HOLE_X[0] - 16} ${TUBE_Y - 12}v-8H${HOLE_X[2] + 16}v8"/>`,
      `<text class="caption" x="${HOLE_X[1]}" y="${TUBE_Y - 30}">left hand</text>`,
      `<path class="bracket" d="M${HOLE_X[3] - 16} ${TUBE_Y - 12}v-8H${HOLE_X[5] + 16}v8"/>`,
      `<text class="caption" x="${HOLE_X[4]}" y="${TUBE_Y - 30}">right hand</text>`,
    );
  }
  if (overblow) {
    parts.push(`<text class="overblow" x="${MOUTH_X}" y="${TUBE_Y + TUBE_H + 30}">blow harder</text>`);
  }
  const covered = holes.map((h, i) => (h ? i + 1 : null)).filter(Boolean);
  const desc = covered.length ? `Cover holes ${covered.join(', ')}` : 'All holes open';
  return `<svg class="flute${compact ? ' compact' : ''}" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="img" aria-label="${label}: ${desc}">${parts.join('')}</svg>`;
}

/** Compact text form used in lists, e.g. "●●● ●○○". */
export function holesText(holes) {
  const s = holes.map((h) => (h ? '●' : '○')).join('');
  return `${s.slice(0, 3)} ${s.slice(3)}`;
}
