// Page controller: wires the pure modules to the DOM in index.html.
// Three screens: Play (lessons), Teach my flute (holes -> note), Add a song.

import { hzToMidi, midiName, mod12, pitchClassCents, solfege } from './music.js';
import {
  FLUTE_COLORS, STANDARD_FINGERINGS, createFlute, fingeringHz, fingeringNoteName, fingeringsByPitch,
  findFingering, forgetFingering, renameFlute, setHomeNote, teachFingering,
} from './flutes.js';
import { PIECES } from './songs/jingle-bells.js';
import { newSongId, parseSong, songFromRecord } from './songs/parse.js';
import { STARTER_FLUTES } from './starter-flutes.js';
import { fitSong } from './fit.js';
import { createLesson, currentNote, feed, feedPlayed, jumpTo, toleranceOf } from './lesson.js';
import { createSegmenter, segmentAll, segmentFeed, segmentFlush } from './segment.js';
import { judgeNote, letterName } from './judge.js';
import { createPerformance, finishPerformance, performanceFeed, scorePerformance } from './performance.js';
import { hintFor } from './feedback.js';
import { captureFeed, createCapture } from './calibrate.js';
import { decodeRecording, startListening } from './pitch/listener.js';
import { pitchTrack } from './pitch/track.js';
import { playSequence, playTone } from './synth.js';
import { startRecording } from './recorder.js';
import { openStore } from './store.js';
import { tuneFromPractice } from './tune.js';
import { breathAdjust, breathFeed, breathFromHistory, createBreath } from './breath.js';
import { createPracticeLog, practiceLogFeed, summarizePractice, PRACTICE_LOG_LIMIT } from './practice-log.js';
import { fluteSvg, holesText } from './ui/flute-svg.js';
import { layoutRows, staffInfo, staffRowSvg } from './ui/staff.js';
import { $, el, toast } from './ui/dom.js';

const HINT_DELAY_MS = 350;
const RESULT_HINT_MS = 12000; // keep a recording or play-along result on screen this long
const METER_RANGE_CENTS = 100;
// Learn: count a note after 200 ms in tune (a wobble under 120 ms is forgiven),
// and move on after 4 s of playing without landing it.
const LEARN_OPTIONS = { holdMs: 200, wobbleMs: 120, giveUpMs: 4000 };
const HOME_NOTE_CHOICES = Array.from({ length: 30 }, (_, i) => 55 + i); // G3 to C6
const STEP_NAMES = ['Do', 'Di', 'Re', 'Ri', 'Mi', 'Fa', 'Fi', 'So', 'Si', 'La', 'Li', 'Ti'];
const TABS = ['play', 'teach', 'songs'];

const app = {
  store: null,
  flutes: [],
  songs: [], // stored song records
  fluteId: null,
  tab: 'play',
  pieceId: 'jingle-bells',
  bpm: 60,
  easy: true, // Learn: any steady note moves on (lesson.js anyNote)
  fit: null,
  lesson: null,
  mic: { state: 'starting', listener: null, error: '' },
  playAlong: null,
  teach: { holes: [1, 1, 1, 1, 1, 1], overblow: false, capture: createCapture(), result: null },
  stopPlayback: null,
  mutedUntil: 0, // ignore the microphone while the app plays a note itself
  hintHeldUntil: 0, // live hints wait while a result is showing
  pendingDelete: null,
  rec: { state: 'idle', handle: null, blob: null, url: '', startIndex: 0, startedAt: 0, timer: 0 },
  lessonSeg: createSegmenter(), // Learn: whole played notes, see onLessonPitch
  lessonFrames: [], // Learn: lesson index at each recent frame
  breath: null, // listening adjusted to the player's breath (breath.js); set by resetBreath()
  perf: null, // Play the song: { state (performance.js), seg (segment.js) }
  verdicts: null, // colours on the sheet: one verdict (or null) per song note
  staff: null, // the fitted song laid out for the staff (ui/staff.js)
};

// ---------- preferences (per viewer, convenience only) ----------

const PREFS_KEY = 'flute-coach:prefs';
function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ fluteId: app.fluteId, pieceId: app.pieceId, bpm: app.bpm, easy: app.easy }));
  } catch {
    // storage blocked: preferences just aren't remembered
  }
}

// ---------- flutes ----------

function selectedFlute() {
  return app.flutes.find((f) => f.id === app.fluteId) ?? null;
}

async function saveFlute(flute) {
  app.flutes = [...app.flutes.filter((f) => f.id !== flute.id), flute];
  try {
    await app.store.flutes.save(flute);
  } catch {
    toast('Could not save that change. Check your connection and try again.');
  }
}

async function addFlute(name) {
  const used = new Set(app.flutes.map((f) => f.color));
  const color = FLUTE_COLORS.find((c) => !used.has(c)) ?? FLUTE_COLORS[app.flutes.length % FLUTE_COLORS.length];
  const flute = createFlute({ name, color });
  await saveFlute(flute);
  return flute;
}

async function setUpTwoFlutes() {
  let chosen = null;
  for (const { isDefault, ...preset } of STARTER_FLUTES) {
    const flute = createFlute(preset);
    await saveFlute(flute);
    if (isDefault || !chosen) chosen = flute;
  }
  selectFlute(chosen.id);
}

async function deleteFlute(id) {
  app.pendingDelete = null;
  app.flutes = app.flutes.filter((f) => f.id !== id);
  try {
    await app.store.flutes.remove(id);
  } catch {
    toast('Could not delete that flute. Try again.');
  }
  if (app.fluteId === id) app.fluteId = app.flutes[0]?.id ?? null;
  savePrefs();
  resetTeach();
  refitLesson();
  renderAll();
}

function selectFlute(id) {
  app.fluteId = id;
  savePrefs();
  resetTeach();
  refitLesson();
  renderAll();
}

// ---------- songs ----------

function allPieces() {
  return [...PIECES, ...app.songs.map(songFromRecord).filter(Boolean)];
}

function currentPiece() {
  const pieces = allPieces();
  return pieces.find((p) => p.id === app.pieceId) ?? pieces.find((p) => p.id === 'jingle-bells');
}

function selectPiece(id) {
  app.pieceId = id;
  savePrefs();
  refitLesson();
  renderPlay();
}

async function saveSong(record) {
  app.songs = [...app.songs.filter((s) => s.id !== record.id), record];
  try {
    await app.store.songs.save(record);
  } catch {
    toast('Could not save the song. Try again.');
  }
}

async function deleteSong(id) {
  app.pendingDelete = null;
  app.songs = app.songs.filter((s) => s.id !== id);
  try {
    await app.store.songs.remove(id);
  } catch {
    toast('Could not delete that song. Try again.');
  }
  if (app.pieceId === id) app.pieceId = 'jingle-bells';
  savePrefs();
  refitLesson();
  renderSongs();
}

// ---------- lesson ----------

function refitLesson(keepIndex = false) {
  const flute = selectedFlute();
  const oldIndex = app.lesson?.index ?? 0;
  stopPlayAlong();
  stopPerformance();
  app.verdicts = null;
  app.fit = flute ? fitSong(currentPiece(), flute) : null;
  app.lesson = app.fit?.ok ? createLesson(app.fit.notes, { ...LEARN_OPTIONS, anyNote: app.easy }) : null;
  app.staff = app.fit?.ok ? staffInfo(app.fit.notes, currentPiece().beatsPerBar ?? 4) : null;
  if (app.lesson && keepIndex) app.lesson = jumpTo(app.lesson, oldIndex);
  resetBreath();
}

function noteName(note) {
  return solfege(note.step) ?? midiName(hzToMidi(note.targetHz));
}

/** "A#": the real note on this flute, which the sheet and stage lead with. */
function noteLetter(note) {
  return letterName(note.targetHz);
}

/** Do-re-mi name (in the song's key) of the flute note closest to hz, in any octave. */
function heardName(hz) {
  const flute = selectedFlute();
  if (!flute || !app.fit?.ok) return null;
  let best = null;
  for (const fingering of flute.fingerings) {
    const cents = Math.abs(pitchClassCents(hz, fingeringHz(flute, fingering)));
    if (!best || cents < best.cents) best = { fingering, cents };
  }
  return best.cents < 60 ? solfege(best.fingering.step - app.fit.shift) : null;
}

// "I hear: Mi (A#4)" under the meter, so a student can see the mic is working.
function renderHearing(event) {
  const line = $('hear-now');
  if (!line) return;
  if (event.hz == null) {
    line.textContent = event.level > 0.01 ? 'I hear sound, but no clear note yet. Blow a steady note.' : 'I hear: nothing yet.';
    return;
  }
  const name = heardName(event.hz);
  line.replaceChildren('I hear: ', el('strong', { text: name ? `${name} (${midiName(hzToMidi(event.hz))})` : midiName(hzToMidi(event.hz)) }));
}

function onLessonPitch(event) {
  if (!app.lesson || app.lesson.done) return;
  const before = app.lesson.index;
  const skippedBefore = app.lesson.skipped;
  const lastCents = app.lesson.lastCents;
  app.lesson = feed(app.lesson, event);
  // Also judge each whole played note when it ends: a wobbly note that never
  // held steady for long enough still counts if it was right overall.
  app.lessonFrames = [...app.lessonFrames.filter((f) => event.time - f.time < 10000), { time: event.time, index: before }];
  const out = segmentFeed(app.lessonSeg, event);
  app.lessonSeg = out.state;
  for (const played of out.notes) {
    const startFrame = app.lessonFrames.find((f) => f.time >= played.start);
    if (startFrame && app.lesson.index === before) app.lesson = feedPlayed(app.lesson, played, startFrame.index);
  }
  if (app.lesson.index !== before) {
    const skipped = app.lesson.skipped !== skippedBefore;
    if (!skipped) playTone(1568, 0.06); // quiet tick: "got it"
    app.hintHeldUntil = 0; // playing on moves past any result message
    renderStage();
    renderSheetState();
    if (skipped) {
      const off = lastCents == null ? 'I could not hear a clear note.' : `It sounded ${Math.abs(Math.round(lastCents))} cents ${lastCents > 0 ? 'high' : 'low'}.`;
      showHint(`Moving on to the next note. ${off}`, 'info', 3000);
    }
  } else {
    renderMeter($('learn-meter'), app.lesson.lastCents, toleranceOf(app.lesson));
    renderHint(event);
  }
  renderHearing(event);
}

function renderHint(event) {
  const s = app.lesson;
  if (performance.now() < app.hintHeldUntil) return;
  if (s.needRelease && event.hz != null) return showHint('Same note again: stop for a moment, then play it again.', 'info');
  if (event.hz == null) return showHint(listeningText(), 'info');
  if (s.heldSince != null) return showHint('That is it. Keep holding.', 'good');
  if (s.wrongSince != null && event.time - s.wrongSince >= HINT_DELAY_MS) {
    showHint(hintFor(event.hz, currentNote(s).targetHz, heardName(event.hz)).text, 'warn');
  }
}

function listeningText() {
  if (app.mic.state === 'on') return 'Listening. Play the note in the picture.';
  if (app.mic.state === 'waiting') return 'Tap anywhere on the page to start listening.';
  return 'Cover the blue holes and play.';
}

// The stage is re-rendered when notes advance, so look the hint up each time.
// holdMs keeps a result on screen instead of live "listening" hints.
function showHint(text, kind, holdMs = 0) {
  app.hintHeldUntil = holdMs ? performance.now() + holdMs : 0;
  const hint = $('learn-hint');
  if (!hint) {
    if (holdMs) toast(text); // a result with no stage to show it; live hints just wait
    return;
  }
  hint.textContent = text;
  hint.dataset.kind = kind;
}

function restartLesson() {
  stopPlayAlong();
  stopPerformance();
  app.verdicts = null;
  if (app.lesson) app.lesson = jumpTo(app.lesson, 0);
  renderStage();
  renderSheetState();
  paintVerdicts();
}

function hearCurrent() {
  const note = app.lesson && currentNote(app.lesson);
  if (!note) return;
  const seconds = Math.max(0.6, (note.beats * 60) / app.bpm);
  playTone(note.targetHz, seconds);
  muteFor(seconds);
}

function hearLine() {
  if (!app.lesson) return;
  stopPlayback();
  const note = currentNote(app.lesson) ?? app.fit.notes.at(-1);
  const line = app.fit.notes.filter((n) => n.line === note.line && n.index >= note.index);
  muteFor(line.reduce((sum, n) => sum + (n.beats * 60) / app.bpm, 0.1));
  app.stopPlayback = playSequence(line, app.bpm, (i) => {
    document.querySelectorAll('.syl.playing').forEach((n) => n.classList.remove('playing'));
    if (i >= 0) document.querySelectorAll(`.syl[data-index="${line[i].index}"]`).forEach((n) => n.classList.add('playing'));
    else app.stopPlayback = null;
  });
}

function muteFor(seconds) {
  app.mutedUntil = performance.now() + seconds * 1000 + 250;
}

function stopPlayback() {
  app.stopPlayback?.();
  app.stopPlayback = null;
  app.mutedUntil = 0;
  document.querySelectorAll('.syl.playing').forEach((n) => n.classList.remove('playing'));
}

// A recording is judged like Play the song: every note gets a colour and the
// take gets a score, from the note the recording started at.
async function checkRecording(file, fromIndex = null) {
  if (!file || !app.lesson) return;
  stopPlayAlong();
  stopPerformance();
  const start = fromIndex ?? (app.lesson.done ? 0 : app.lesson.index);
  showHint('Checking your recording…', 'info', RESULT_HINT_MS);
  let samples, sampleRate;
  try {
    ({ samples, sampleRate } = await decodeRecording(file));
  } catch {
    showHint('Could not read that recording. Try a different file or record again.', 'warn', RESULT_HINT_MS);
    return;
  }
  const events = pitchTrack(samples, sampleRate);
  const notes = app.fit.notes.slice(start);
  let state = createPerformance(notes, flutePitches());
  for (const played of segmentAll(events)) state = performanceFeed(state, played);
  state = finishPerformance(state);
  app.verdicts = app.fit.notes.map((n) => (n.index < start ? null : state.verdicts[n.index - start]));
  const score = scorePerformance(state);
  renderScoreCard(score, notes, {
    title: start === 0 ? 'Your recording' : `Your recording, from "${notes[0].lyric || noteName(notes[0])}"`,
    note: score.right === 0 ? zeroNotesReason(events, notes[0]) : '',
  });
}

// When a recording matched nothing, say whether the app heard no notes at all
// or heard a different note, so the student knows what to change.
function zeroNotesReason(events, wanted) {
  const voiced = events.filter((e) => e.hz != null);
  if (voiced.length < 5) {
    return 'I could not hear a clear flute note in that recording. Hold the flute closer to the computer and blow one steady note, then record again.';
  }
  const counts = new Map();
  for (const e of voiced) {
    const name = heardName(e.hz) ?? midiName(hzToMidi(e.hz));
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const [mostly] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return `I heard mostly ${mostly}, but the note to play is ${noteName(wanted)}. Copy the holes in the picture exactly. If they already match, teach your flute this note on the Teach tab.`;
}

// ---------- play the song (a whole run-through, judged note by note) ----------

const BEST_KEY = 'flute-coach:best';
const VERDICT_LABEL = { right: 'right', flat: 'flat', sharp: 'sharp', low: 'too low', high: 'too high', missed: 'missed' };

/** Every pitch this flute can play, so a judge can tell "out of tune" from "a different note". */
function flutePitches() {
  const flute = selectedFlute();
  return flute ? flute.fingerings.map((f) => fingeringHz(flute, f)) : [];
}

function startPerformance() {
  if (!app.fit?.ok) return;
  if (app.mic.state !== 'on') {
    toast('Play the song needs the microphone to be listening.');
    return;
  }
  stopPlayback();
  stopPlayAlong();
  app.perf = { state: createPerformance(app.fit.notes, flutePitches()), seg: createSegmenter() };
  app.verdicts = app.perf.state.verdicts;
  app.lesson = jumpTo(app.lesson, 0);
  renderPerformButton();
  renderStage();
  renderSheetState();
  paintVerdicts();
  showHint('Play the whole song. Each note lights up as you play it. Keep going if you slip.', 'info');
}

function onPerformancePitch(event) {
  const perf = app.perf;
  const out = segmentFeed(perf.seg, event);
  perf.seg = out.state;
  for (const played of out.notes) applyPlayed(played);
  renderHearing(event);
}

function applyPlayed(played) {
  const perf = app.perf;
  const before = perf.state.index;
  perf.state = performanceFeed(perf.state, played);
  if (perf.state.index === before) return; // an extra repeat, ignored
  app.verdicts = perf.state.verdicts;
  paintVerdicts();
  if (perf.state.done) {
    endPerformance();
    return;
  }
  app.lesson = jumpTo(app.lesson, perf.state.index);
  renderStage();
  renderSheetState();
  showVerdictHint(perf.state.verdicts[perf.state.index - 1], app.fit.notes[perf.state.index - 1]);
}

function showVerdictHint(v, note) {
  const name = note.lyric ? `"${note.lyric}"` : noteLetter(note);
  const texts = {
    right: [`${name}: right!`, 'good'],
    flat: [`${name}: a little flat (too low). Blow a touch harder.`, 'bad'],
    sharp: [`${name}: a little sharp (too high). Blow a touch softer.`, 'sharp'],
    low: [`${name}: too low. You played ${v.heard}, the note was ${noteLetter(note)}.`, 'bad'],
    high: [`${name}: too high. You played ${v.heard}, the note was ${noteLetter(note)}.`, 'sharp'],
    missed: [`Missed ${name}. Keep going.`, 'info'],
  };
  showHint(...texts[v.kind]);
}

/** Finish button: judge the note still sounding, mark the rest missed. */
function finishPerformanceNow() {
  const perf = app.perf;
  if (!perf) return;
  const out = segmentFlush(perf.seg, performance.now());
  for (const played of out.notes) perf.state = performanceFeed(perf.state, played);
  endPerformance();
}

function endPerformance() {
  const state = finishPerformance(app.perf.state);
  app.perf = null;
  app.verdicts = state.verdicts;
  const score = scorePerformance(state);
  const best = saveBest(app.pieceId, score);
  renderPerformButton();
  paintVerdicts();
  renderBest();
  renderScoreCard(score, app.fit.notes, { title: 'You played the song', best });
}

function stopPerformance() {
  if (!app.perf) return;
  app.perf = null;
  renderPerformButton();
}

function renderPerformButton() {
  const btn = $('perform-btn');
  if (btn) btn.textContent = app.perf ? 'Finish' : 'Play the song';
}

/** Colour every note on the sheet with its verdict, with a word for colour-blind students. */
function paintVerdicts() {
  document.querySelectorAll('.syl').forEach((node) => {
    const v = app.verdicts?.[Number(node.dataset.index)];
    const label = node.querySelector('.syl-verdict');
    if (v) node.dataset.verdict = v.kind;
    else delete node.dataset.verdict;
    if (label) label.textContent = v ? VERDICT_LABEL[v.kind] : '';
    const note = app.fit?.notes[Number(node.dataset.index)];
    if (note) {
      const played = v?.heard && v.kind !== 'right' ? ` You played ${v.heard}.` : '';
      node.title = `${noteLetter(note)} (${noteName(note)}): ${holesText(note.fingering.holes)}.${played}`;
    }
  });
}

/**
 * @param notes the notes the score covers; score.problems index into them
 * @param options { title, best (a new best score?), note (extra advice) }
 */
function renderScoreCard(score, notes, { title, best = false, note = '' }) {
  // Park the practise lesson at the end so live playing doesn't replace the card.
  app.lesson = jumpTo(app.lesson, app.lesson.notes.length);
  const problems = score.problems.map((i) => notes[i]);
  const words = problems.slice(0, 8).map((n) => (n.lyric ? `"${n.lyric}"` : noteLetter(n))).join(', ');
  $('stage').replaceChildren(
    el('div', { class: 'score-card' },
      el('p', { class: 'score-sub', text: title }),
      el('p', { class: 'score-big', text: `${score.right} / ${score.total}` }),
      el('p', { text: `You got ${score.right} out of ${score.total} notes right.${best ? ' Your best yet!' : ''}` }),
      el('ul', { class: 'score-counts' },
        el('li', { class: 'c-right', text: `${score.right} right` }),
        score.low ? el('li', { class: 'c-flat', text: `${score.low} too low` }) : null,
        score.high ? el('li', { class: 'c-sharp', text: `${score.high} too high` }) : null,
        score.missed ? el('li', { class: 'c-missed', text: `${score.missed} missed` }) : null),
      note ? el('p', { class: 'notice', text: note }) : null,
      problems.length ? el('p', { class: 'score-sub', text: `Practise: ${words}${problems.length > 8 ? '…' : ''}` }) : null,
      el('div', { class: 'row' },
        problems.length
          ? el('button', { class: 'btn', onclick: () => practiseFrom(problems[0].index), text: 'Practise these notes' })
          : null,
        el('button', { class: 'btn primary', onclick: startPerformance, text: 'Play again' }))),
  );
}

function practiseFrom(index) {
  app.lesson = jumpTo(app.lesson, index);
  renderStage();
  renderSheetState();
}

function loadBest() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/** Remember the best score per song; returns true for a new best. */
function saveBest(pieceId, score) {
  const all = loadBest();
  const old = all[pieceId];
  if (old && old.total === score.total && old.right >= score.right) return false;
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify({ ...all, [pieceId]: { right: score.right, total: score.total } }));
  } catch {
    // storage blocked: best scores just aren't remembered
  }
  return score.right > 0;
}

function renderBest() {
  const line = $('best-score');
  const best = loadBest()[app.pieceId];
  line.hidden = !best;
  line.textContent = best ? `Your best for this song: ${best.right} / ${best.total}` : '';
}

// ---------- recorder ----------

async function toggleRecording() {
  const rec = app.rec;
  if (rec.state === 'recording') {
    clearInterval(rec.timer);
    const blob = await rec.handle.stop();
    if (rec.url) URL.revokeObjectURL(rec.url);
    app.rec = { ...rec, state: 'recorded', handle: null, blob, url: URL.createObjectURL(blob), timer: 0 };
    renderRecorder();
    return;
  }
  stopPlayback();
  stopPlayAlong();
  stopPerformance();
  try {
    const handle = await startRecording();
    app.rec = {
      ...rec,
      state: 'recording',
      handle,
      startIndex: app.lesson?.index ?? 0,
      startedAt: performance.now(),
      timer: setInterval(renderRecorder, 500),
    };
  } catch {
    toast('The app cannot use the microphone here. Use "Upload a recording" under More instead.');
  }
  renderRecorder();
}

function discardRecording() {
  if (app.rec.url) URL.revokeObjectURL(app.rec.url);
  app.rec = { ...app.rec, state: 'idle', blob: null, url: '' };
  renderRecorder();
}

function renderRecorder() {
  const box = $('recorder');
  if (!box) return;
  const rec = app.rec;
  if (rec.state === 'recording') {
    const secs = Math.floor((performance.now() - rec.startedAt) / 1000);
    const time = `Recording ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const label = box.querySelector('#rec-time');
    if (label) {
      label.textContent = time;
      return;
    }
    box.replaceChildren(
      el('button', { class: 'btn rec-btn recording', id: 'rec-btn', onclick: toggleRecording, text: 'Stop' }),
      el('span', { class: 'rec-time', id: 'rec-time', 'aria-live': 'polite', text: time }),
    );
    return;
  }
  if (rec.state === 'recorded') {
    box.replaceChildren(
      el('audio', { controls: true, src: rec.url, class: 'rec-audio' }),
      el('div', { class: 'row' },
        el('button', { class: 'btn primary', onclick: () => checkRecording(rec.blob, rec.startIndex), text: 'Check this recording' }),
        el('button', { class: 'btn', onclick: () => { discardRecording(); toggleRecording(); }, text: 'Record again' }),
        el('button', { class: 'btn quiet', onclick: discardRecording, text: 'Delete' })),
    );
    return;
  }
  box.replaceChildren(el('button', { class: 'btn rec-btn', id: 'rec-btn', onclick: toggleRecording, text: 'Record yourself' }));
}

// ---------- play along ----------

function startPlayAlong() {
  if (!app.lesson) return;
  if (app.mic.state !== 'on') {
    toast('Play along needs the microphone to be listening.');
    return;
  }
  stopPlayback();
  stopPlayAlong();
  stopPerformance();
  const beatMs = 60000 / app.bpm;
  const first = currentNote(app.lesson) ?? app.fit.notes[0];
  const countIn = 4;
  const startAt = performance.now() + countIn * beatMs;
  let t = startAt;
  const windows = app.fit.notes
    .filter((n) => n.index >= first.index)
    .map((note) => {
      const w = { note, start: t, end: t + note.beats * beatMs };
      t = w.end;
      return w;
    });
  for (let i = 0; i < countIn; i++) setTimeout(() => app.playAlong && playTone(i === 0 ? 1320 : 990, 0.05), i * beatMs);
  app.playAlong = { windows, current: -1, engine: null, heard: [], verdicts: [], rafId: 0, startAt };
  app.verdicts = app.fit.notes.map(() => null);
  paintVerdicts();
  $('playalong-btn').textContent = 'Stop playing along';
  tickPlayAlong();
}

function tickPlayAlong() {
  const pa = app.playAlong;
  if (!pa) return;
  const now = performance.now();
  if (now < pa.startAt) showHint(`Get ready… ${Math.ceil((pa.startAt - now) / (60000 / app.bpm))}`, 'info');
  const index = pa.windows.findIndex((w) => now >= w.start && now < w.end);
  if (index !== pa.current) {
    finishWindow(pa);
    if (index === -1 && now >= pa.windows.at(-1).end) {
      const notes = pa.windows.map((w) => w.note);
      stopPlayAlong();
      renderScoreCard(scorePerformance({ notes, verdicts: pa.verdicts }), notes, { title: 'Playing along with the beat' });
      return;
    }
    if (index >= 0) {
      const w = pa.windows[index];
      pa.heard = [];
      pa.engine = createLesson([w.note], { holdMs: Math.min(200, (w.end - w.start) * 0.4) });
      app.lesson = jumpTo(app.lesson, w.note.index);
      renderStage();
      renderSheetState();
      showHint('', 'info');
    }
    pa.current = index;
  }
  pa.rafId = requestAnimationFrame(tickPlayAlong);
}

// A beat window closes: right if the note was held in time, otherwise judge
// the middle of what was heard in it (or missed if nothing was).
function finishWindow(pa) {
  if (pa.current < 0) return;
  const w = pa.windows[pa.current];
  let verdict;
  if (pa.engine?.done) verdict = { kind: 'right', cents: 0, heard: noteLetter(w.note) };
  else if (pa.heard.length >= 5) {
    const sorted = [...pa.heard].sort((a, b) => a - b);
    verdict = judgeNote(sorted[sorted.length >> 1], w.note, flutePitches());
    if (verdict.kind === 'right') verdict = { ...verdict, kind: 'missed' }; // in tune but never held long enough
  } else verdict = { kind: 'missed', cents: null, heard: null };
  pa.verdicts[pa.current] = verdict;
  app.verdicts[w.note.index] = verdict;
  paintVerdicts();
}

function onPlayAlongPitch(event) {
  const pa = app.playAlong;
  if (pa?.engine && event.hz != null) pa.heard.push(event.hz);
  if (pa?.engine && !pa.engine.done) {
    pa.engine = feed(pa.engine, event);
    renderMeter($('learn-meter'), pa.engine.lastCents, toleranceOf(pa.engine));
  }
  renderHearing(event);
}

function stopPlayAlong() {
  if (!app.playAlong) return;
  cancelAnimationFrame(app.playAlong.rafId);
  app.playAlong = null;
  const btn = $('playalong-btn');
  if (btn) btn.textContent = 'Play along with a beat';
}

// ---------- microphone (on by default) ----------

async function startMic() {
  app.mic = { state: 'starting', listener: null, error: '' };
  renderMic();
  let audioState = 'running';
  try {
    const listener = await startListening(onPitch, (state) => {
      audioState = state;
      if (!app.mic.listener || app.mic.listener !== listener) return;
      if (state === 'ended') {
        // The phone switched the microphone off (e.g. the app went to the
        // background): ask for it again.
        listener.stop();
        startMic();
        return;
      }
      app.mic.state = state === 'running' ? 'on' : 'waiting';
      renderMic();
    });
    app.mic = { state: audioState === 'running' ? 'on' : 'waiting', listener, error: '' };
  } catch (err) {
    const blocked = err?.name === 'NotAllowedError' || err?.name === 'SecurityError' || err?.message === 'no-microphone-api';
    app.mic = {
      state: 'blocked',
      listener: null,
      error: blocked
        ? 'The microphone is blocked. Allow it for this page in your browser (on a computer: the lock or camera icon in the address bar; on an iPhone: the aA button, then Website Settings, then Microphone; on Android: the icon left of the address, then Permissions), then press Try again.'
        : 'No microphone found. Plug one in, then press Try again.',
    };
  }
  renderMic();
  if (app.tab === 'play') renderStage();
}

// stateAtPress: the state when the button was pressed. Pressing also wakes
// held-back audio, which can flip "waiting" to "on" before the click lands.
function toggleMic(stateAtPress = app.mic.state) {
  if (stateAtPress === 'waiting' && app.mic.listener) {
    app.mic.listener.resume();
    return;
  }
  if (app.mic.state === 'on' || app.mic.state === 'waiting') {
    app.mic.listener?.stop();
    app.mic = { state: 'paused', listener: null, error: '' };
    stopPlayAlong();
    stopPerformance();
    renderMic();
    return;
  }
  startMic();
}

function onPitch(event) {
  if (event.time < app.mutedUntil || app.rec.state === 'recording') return;
  if (app.tab === 'play') {
    logPractice(event); // the log keeps what was really played
    const heard = { ...event, hz: breathAdjust(app.breath, event.hz) };
    if (app.perf) onPerformancePitch(heard);
    else if (app.playAlong) onPlayAlongPitch(heard);
    else onLessonPitch(heard);
  } else if (app.tab === 'teach') {
    onTeachPitch(event);
  }
}

// ---------- practice data (what was played vs what was expected) ----------

const PRACTICE_KEY = 'flute-coach:practice-log';
let practiceLog = createPracticeLog();
let practiceEntries = loadPracticeEntries();

function loadPracticeEntries() {
  try {
    const list = JSON.parse(localStorage.getItem(PRACTICE_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Start the breath adjustment from this flute's practice history: only notes
 * played since the flute was last changed (taught or tuned), because those
 * were judged against the pitches it has now.
 */
function resetBreath() {
  const flute = selectedFlute();
  if (!flute) {
    app.breath = createBreath();
    return;
  }
  const since = flute.updatedAt ?? 0;
  const cents = practiceEntries
    .filter((e) => e.flute === flute.name && (!e.at || Date.parse(e.at) > since))
    .map((e) => e.cents);
  app.breath = breathFromHistory(cents);
  renderPracticeData();
}

/** The note the app wants right now on the Play tab, in whichever mode. */
function practiceContext() {
  let mode = 'learn';
  let note = app.lesson && !app.lesson.done ? currentNote(app.lesson) : null;
  if (app.perf) {
    mode = 'song';
    note = app.perf.state.done ? null : app.perf.state.notes[app.perf.state.index];
  } else if (app.playAlong) {
    mode = 'playalong';
    note = app.playAlong.windows[app.playAlong.current]?.note ?? null;
  }
  if (!note) return null;
  return {
    mode,
    index: note.index,
    expectedHz: note.targetHz,
    letter: noteLetter(note),
    step: note.step,
    toleranceCents: note.toleranceCents ?? null,
    holes: note.fingering?.holes ? note.fingering.holes.join('') + (note.fingering.overblow ? '+' : '') : null,
  };
}

function logPractice(event) {
  const out = practiceLogFeed(practiceLog, event, practiceContext());
  practiceLog = out.state;
  if (out.entries.length === 0) return;
  const flute = selectedFlute();
  for (const e of out.entries) {
    practiceEntries.push({ ...e, flute: flute?.name ?? null, song: currentPiece()?.title ?? null });
    app.breath = breathFeed(app.breath, e.cents);
  }
  if (practiceEntries.length > PRACTICE_LOG_LIMIT) practiceEntries = practiceEntries.slice(-PRACTICE_LOG_LIMIT);
  savePracticeSoon();
  renderPracticeData();
}

// Saving thousands of notes takes a moment, so it waits for a pause in playing
// (and happens at once if the page is closed) instead of after every note.
let practiceSaveTimer = 0;
function savePracticeSoon() {
  clearTimeout(practiceSaveTimer);
  practiceSaveTimer = setTimeout(savePracticeNow, 4000);
}
function savePracticeNow() {
  if (!practiceSaveTimer) return; // nothing new since the last save
  clearTimeout(practiceSaveTimer);
  practiceSaveTimer = 0;
  try {
    localStorage.setItem(PRACTICE_KEY, JSON.stringify(practiceEntries));
  } catch {
    // storage full: keep logging in memory, the download still has it all
  }
  sendPracticeToPc();
}

/**
 * On the PC, the app's own little server (windows/server.py) keeps a copy of
 * the practice data in practice-log.json next to the app, so it can be looked
 * at without downloading anything. Elsewhere (phones, GitHub Pages) this does
 * nothing.
 */
function sendPracticeToPc(beacon = false) {
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) return;
  const body = JSON.stringify(practiceExport());
  if (beacon && navigator.sendBeacon) navigator.sendBeacon('/practice-log', new Blob([body], { type: 'application/json' }));
  else fetch('/practice-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < 60000 }).catch(() => {});
}
window.addEventListener('pagehide', savePracticeNow);

function renderPracticeData() {
  const count = $('practice-count');
  if (!count) return;
  const n = practiceEntries.length;
  const summary = summarizePractice(practiceEntries.slice(-200))
    .map((s) => `${s.expected} ${s.medianCents > 0 ? '+' : ''}${Math.round(s.medianCents)}`)
    .join(' · ');
  const shift = app.breath?.offsetCents ?? 0;
  const adjust = Math.abs(shift) >= 10
    ? ` The app now listens ${Math.abs(Math.round(shift))} cents ${shift > 0 ? 'higher' : 'lower'} to match your breath.`
    : '';
  count.textContent = n
    ? `${n} notes recorded. Recently, cents off per note (+ is high): ${summary}.${adjust}`
    : 'Nothing recorded yet. Play on the Play a song tab and every note is written down.';
}

function practiceExport() {
  const flute = selectedFlute();
  return {
    app: 'flute-coach practice log',
    exportedAt: new Date().toISOString(),
    flute: flute ? { name: flute.name, homeMidi: flute.homeMidi, fingerings: flute.fingerings.map((f) => ({ ...f, hz: Math.round(fingeringHz(flute, f) * 100) / 100 })) } : null,
    summary: summarizePractice(practiceEntries),
    flutes: app.flutes,
    breathCents: app.breath?.offsetCents ?? 0,
    easy: app.easy,
    entries: practiceEntries,
  };
}

function downloadPracticeData() {
  savePracticeSoon();
  savePracticeNow();
  const data = practiceExport();
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `flute-practice-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Retune the selected flute to the pitches this player really makes (see tune.js). */
async function tuneToMyPlaying() {
  const flute = selectedFlute();
  if (!flute) return;
  const { flute: tuned, changes, shiftCents } = tuneFromPractice(flute, practiceEntries);
  if (changes.length === 0) {
    const mine = practiceEntries.filter((e) => e.flute === flute.name).length;
    toast(mine < 10
      ? `Only ${mine} notes recorded on ${flute.name} so far: play a few more, then press Tune again.`
      : Math.abs(shiftCents) < 15
        ? `${flute.name} already matches how you play (about ${Math.abs(shiftCents)} cents off overall). Nothing to change.`
        : `Could not tune ${flute.name} from these notes yet: play each note of the song a few more times, then try again.`);
    return;
  }
  await saveFlute(tuned);
  refitLesson(true);
  renderAll();
  const list = changes.map((c) => `${letterName(c.toHz)} ${c.cents > 0 ? '+' : ''}${c.cents}`).join(', ');
  const overall = Math.abs(shiftCents) >= 50
    ? ` Overall you play about ${Math.abs(shiftCents) >= 80 ? 'a half step' : 'a quarter step'} ${shiftCents > 0 ? 'high' : 'low'}, so the app now expects that.`
    : '';
  toast(`Tuned ${flute.name} to how you play (${list} cents).${overall}`);
}

function clearPracticeData() {
  if (!practiceEntries.length) return;
  if (app.pendingDelete !== 'practice') {
    app.pendingDelete = 'practice';
    toast('Press Clear again to delete the recorded practice data.');
    setTimeout(() => app.pendingDelete === 'practice' && (app.pendingDelete = null), 4000);
    return;
  }
  app.pendingDelete = null;
  practiceEntries = [];
  localStorage.removeItem(PRACTICE_KEY);
  renderPracticeData();
}

// Keep a phone's screen awake while the app listens: the student's hands are
// on the flute, not the screen. Browsers drop the lock when the page is
// hidden, so it is asked for again on return (see wire()).
let wakeLock = null;
let wakeLockAsking = false;
async function syncWakeLock() {
  const want = app.mic.state === 'on' && document.visibilityState === 'visible';
  if (want && !wakeLock && !wakeLockAsking && navigator.wakeLock) {
    wakeLockAsking = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => wakeLock === lock && (wakeLock = null));
      wakeLock = lock;
      if (app.mic.state !== 'on') syncWakeLock(); // paused while we were asking
    } catch {
      // Not allowed here (battery saver, old browser): the screen may dim.
    } finally {
      wakeLockAsking = false;
    }
  } else if (!want && wakeLock) {
    const lock = wakeLock;
    wakeLock = null;
    lock.release().catch(() => {});
  }
}

function renderMic() {
  syncWakeLock();
  const btn = $('mic-btn');
  const labels = { starting: 'Starting microphone…', on: 'Listening', waiting: 'Tap to start listening', paused: 'Paused: tap to listen', blocked: 'Try again' };
  btn.textContent = labels[app.mic.state];
  btn.dataset.state = app.mic.state;
  btn.setAttribute('aria-pressed', String(app.mic.state === 'on'));
  const banner = $('mic-banner');
  banner.hidden = app.mic.state !== 'blocked';
  banner.textContent = app.mic.error;
}

// ---------- teach my flute ----------

function resetTeach(holes = null) {
  const flute = selectedFlute();
  const suggestion = flute && (holes ?? nextUntaught(flute)?.holes);
  app.teach = {
    holes: [...(suggestion ?? app.teach.holes)],
    overblow: holes ? app.teach.overblow : false,
    capture: createCapture(),
    result: null,
  };
}

function nextUntaught(flute) {
  const ids = new Set(STANDARD_FINGERINGS.filter((f) => !f.overblow).map((f) => f.id));
  return flute.fingerings.find((f) => ids.has(f.id) && !f.hz) ?? null;
}

function toggleHole(i) {
  const holes = [...app.teach.holes];
  holes[i] = holes[i] ? 0 : 1;
  resetTeach(holes);
  renderTeach();
}

function onTeachPitch(event) {
  const t = app.teach;
  if (t.result || !selectedFlute()) return;
  const { capture, progress, hz } = captureFeed(t.capture, event);
  t.capture = capture;
  $('teach-ring')?.style.setProperty('--p', String(progress));
  const heard = $('teach-heard');
  if (heard) heard.textContent = event.hz ? `Hearing ${midiName(hzToMidi(event.hz))}… keep holding` : listeningPrompt();
  if (hz) learnNote(hz);
}

function listeningPrompt() {
  return app.mic.state === 'on' ? 'Play and hold the note for about a second.' : 'Waiting for the microphone…';
}

async function learnNote(hz) {
  const t = app.teach;
  const flute = teachFingering(selectedFlute(), t.holes, hz, { overblow: t.overblow });
  t.result = { hz, holes: [...t.holes] };
  playTone(1568, 0.06);
  await saveFlute(flute);
  refitLesson(true);
  renderTeach();
}

async function forget(fingeringId) {
  await saveFlute(forgetFingering(selectedFlute(), fingeringId));
  refitLesson(true);
  renderTeach();
}

function hearFingering(fingering) {
  const hz = fingeringHz(selectedFlute(), fingering);
  playTone(hz, 0.8);
  muteFor(0.8);
}

function fingeringLabel(flute, fingering) {
  const doReMi = solfege(fingering.step);
  return doReMi ? `${fingeringNoteName(flute, fingering)} (${doReMi})` : fingeringNoteName(flute, fingering);
}

function renderTeach() {
  const flute = selectedFlute();
  $('teach-empty').hidden = Boolean(flute);
  $('teach-body').hidden = !flute;
  if (!flute) return;
  const t = app.teach;

  const picture = el('div', { class: 'picture teach-picture' });
  picture.innerHTML = fluteSvg(t.holes, { overblow: t.overblow, label: 'Holes you are covering' });
  picture.querySelectorAll('[data-hole]').forEach((c) => c.addEventListener('click', () => toggleHole(Number(c.dataset.hole))));

  const holeButtons = el('div', { class: 'hole-buttons', role: 'group', 'aria-label': 'Holes you are covering' },
    ...t.holes.map((h, i) => el('button', {
      class: 'hole-btn', 'aria-pressed': String(Boolean(h)), onclick: () => toggleHole(i),
      text: `${i + 1}: ${h ? 'covered' : 'open'}`,
    })));

  const known = findFingering(flute, t.holes, t.overblow);
  const status = t.result
    ? el('div', { class: 'teach-result' },
      el('p', { class: 'cal-result', text: `Learned: ${holesText(t.result.holes)} makes ${midiName(hzToMidi(t.result.hz))}.` }),
      el('div', { class: 'row' },
        el('button', { class: 'btn primary', onclick: () => { resetTeach(); renderTeach(); }, text: nextUntaught(flute) ? 'Teach the next note' : 'Teach another note' }),
        el('button', { class: 'btn', onclick: () => { resetTeach(t.holes); renderTeach(); }, text: 'Teach this one again' })))
    : el('div', { class: 'cal-live' },
      el('div', { class: 'ring', id: 'teach-ring', 'aria-hidden': 'true' }),
      el('p', { id: 'teach-heard', 'aria-live': 'polite', text: listeningPrompt() }));

  $('teach-card').replaceChildren(...[
    el('h2', { text: `Teach ${flute.name} a note` }),
    el('ol', { class: 'steps' },
      el('li', { text: 'Tap the holes on the picture so it matches your fingers. Blue means covered, black means open.' }),
      el('li', { text: 'Play that note and hold it steady.' }),
      el('li', { text: 'The app learns which note those holes make on this flute.' })),
    picture,
    holeButtons,
    el('label', { class: 'check' },
      el('input', { type: 'checkbox', id: 'teach-overblow', checked: t.overblow,
        onchange: (e) => { app.teach.overblow = e.target.checked; resetTeach(app.teach.holes); renderTeach(); } }),
      el('span', { text: 'I am blowing harder for a high note' })),
    known?.hz && !t.result ? el('p', { class: 'muted', text: `Already learned: ${fingeringLabel(flute, known)}. Play it to teach it again.` }) : null,
    status,
  ].filter(Boolean));

  $('known-title').textContent = `What ${flute.name} knows`;
  $('known-list').replaceChildren(...fingeringsByPitch(flute).map((f) => {
    const mini = el('div', { class: 'mini' });
    mini.innerHTML = fluteSvg(f.holes, { compact: true, overblow: f.overblow, label: fingeringLabel(flute, f) });
    const added = !STANDARD_FINGERINGS.some((s) => s.id === f.id);
    return el('li', { class: 'known-row' },
      mini,
      el('div', { class: 'known-name' },
        el('strong', { text: fingeringLabel(flute, f) }),
        el('span', { class: 'badge', 'data-learned': String(Boolean(f.hz)), text: f.hz ? 'learned by ear' : 'standard guess' })),
      el('div', { class: 'row' },
        el('button', { class: 'btn small', onclick: () => hearFingering(f), text: 'Hear' }),
        el('button', { class: 'btn small', onclick: () => { resetTeach(f.holes); app.teach.overblow = f.overblow; renderTeach(); window.scrollTo({ top: 0, behavior: 'smooth' }); }, text: 'Teach' }),
        f.hz || added ? el('button', { class: 'btn small quiet', onclick: () => forget(f.id), text: 'Forget' }) : null));
  }));

  renderFluteSettings(flute);
}

function renderFluteSettings(flute) {
  const confirming = app.pendingDelete === flute.id;
  $('flute-settings').replaceChildren(
    el('div', { class: 'card-row' },
      el('label', { class: 'field' }, el('span', { text: 'Name' }),
        el('input', { id: `name-${flute.id}`, value: flute.name, maxlength: '40',
          onchange: async (e) => { await saveFlute(renameFlute(flute, e.target.value)); renderFluteChips(); renderTeach(); } })),
      el('label', { class: 'field' }, el('span', { text: 'Note with all holes covered' }),
        el('select', { id: `key-${flute.id}`,
          onchange: async (e) => { await saveFlute(setHomeNote(flute, Number(e.target.value))); refitLesson(true); renderTeach(); } },
        ...homeNoteChoices(flute.homeMidi).map((m) => el('option', { value: String(m), selected: m === flute.homeMidi, text: midiName(m) }))))),
    el('div', { class: 'card-actions' },
      confirming
        ? el('span', { class: 'confirm' },
          el('span', { text: `Delete ${flute.name} and everything it learned?` }),
          el('button', { class: 'btn danger', onclick: () => deleteFlute(flute.id), text: 'Delete' }),
          el('button', { class: 'btn', onclick: () => { app.pendingDelete = null; renderTeach(); }, text: 'Keep' }))
        : el('button', { class: 'btn quiet', onclick: () => { app.pendingDelete = flute.id; renderTeach(); }, text: `Delete ${flute.name}` })),
  );
}

function homeNoteChoices(current) {
  return HOME_NOTE_CHOICES.includes(current) ? HOME_NOTE_CHOICES : [...HOME_NOTE_CHOICES, current].sort((a, b) => a - b);
}

/** "Mi, Fa" for the song steps a flute is missing. */
function missingNames(fit) {
  return [...new Set(fit.missingSteps.map((step) => STEP_NAMES[mod12(step)]))].join(', ');
}

// ---------- add a song ----------

function songPreview() {
  const result = parseSong($('song-notes').value, $('song-lyrics').value);
  const out = $('song-preview');
  const save = $('song-save');
  if (!$('song-notes').value.trim()) {
    out.textContent = '';
    save.disabled = true;
    return;
  }
  if (!result.ok) {
    out.textContent = result.errors.join(' ');
    out.dataset.kind = 'warn';
    save.disabled = true;
    return;
  }
  const flute = selectedFlute();
  const fit = flute ? fitSong({ notes: result.notes }, flute) : null;
  const names = fit?.ok ? [...new Set(fit.notes.map((n) => noteName(n)))].join(', ') : '';
  out.textContent = !flute
    ? `${result.notes.length} notes.`
    : fit.ok
      ? `${result.notes.length} notes. ${flute.name} can play it, using ${names}.`
      : `${result.notes.length} notes. ${flute.name} cannot play ${missingNames(fit)} yet. Teach it those notes, then try again.`;
  out.dataset.kind = !flute || fit.ok ? 'good' : 'warn';
  save.disabled = false;
}

async function submitSong(e) {
  e.preventDefault();
  const notesText = $('song-notes').value;
  if (!parseSong(notesText).ok) return;
  const record = {
    id: newSongId(),
    title: $('song-title').value.trim() || 'My song',
    notesText,
    lyricsText: $('song-lyrics').value,
    updatedAt: Date.now(),
  };
  await saveSong(record);
  $('song-form').reset();
  songPreview();
  toast(`Saved "${record.title}".`);
  app.tab = 'play';
  selectPiece(record.id);
  renderTabs();
}

function renderSongs() {
  const list = $('song-list');
  if (app.songs.length === 0) {
    list.replaceChildren(el('li', { class: 'muted', text: 'No songs added yet.' }));
    return;
  }
  list.replaceChildren(...app.songs.map((record) => {
    const piece = songFromRecord(record);
    const confirming = app.pendingDelete === record.id;
    return el('li', { class: 'song-row' },
      el('div', { class: 'known-name' },
        el('strong', { text: record.title }),
        el('span', { class: 'muted', text: piece ? `${piece.notes.length} notes` : 'Has notes the app cannot read' })),
      el('div', { class: 'row' },
        piece ? el('button', { class: 'btn small primary', onclick: () => { app.tab = 'play'; renderTabs(); selectPiece(record.id); }, text: 'Play' }) : null,
        confirming
          ? el('span', { class: 'confirm' },
            el('button', { class: 'btn small danger', onclick: () => deleteSong(record.id), text: 'Delete' }),
            el('button', { class: 'btn small', onclick: () => { app.pendingDelete = null; renderSongs(); }, text: 'Keep' }))
          : el('button', { class: 'btn small quiet', onclick: () => { app.pendingDelete = record.id; renderSongs(); }, text: 'Delete' })));
  }));
}

// ---------- play screen ----------

function renderAll() {
  renderFluteChips();
  renderMic();
  renderTabs();
  renderPlay();
  renderTeach();
  renderSongs();
  songPreview();
}

function renderFluteChips() {
  $('flute-chips').replaceChildren(
    ...app.flutes.map((f) =>
      el('button', { class: `chip flute-${f.color}`, 'aria-pressed': String(f.id === app.fluteId), onclick: () => selectFlute(f.id) },
        el('span', { class: 'dot', 'aria-hidden': 'true' }), el('span', { text: f.name }))),
  );
  $('storage-note').textContent = app.store?.label ?? '';
}

function renderTabs() {
  for (const tab of TABS) {
    $(`tab-${tab}`).setAttribute('aria-selected', String(app.tab === tab));
    $(`panel-${tab}`).hidden = app.tab !== tab;
  }
}

function renderPlay() {
  const flute = selectedFlute();
  $('play-empty').hidden = Boolean(flute);
  $('play-body').hidden = !flute;
  if (!flute) return;

  const piece = currentPiece();
  const custom = app.songs.map(songFromRecord).filter(Boolean);
  $('song-select').replaceChildren(...[
    ...PIECES.map((p) => el('option', { value: p.id, selected: p.id === piece.id, text: p.title })),
    custom.length
      ? el('optgroup', { label: 'Your songs' }, ...custom.map((p) => el('option', { value: p.id, selected: p.id === piece.id, text: p.title })))
      : null,
  ].filter(Boolean));
  $('bpm').value = String(app.bpm);
  $('bpm-out').textContent = `${app.bpm} beats a minute`;
  $('sheet-credit').textContent = [piece.credit, 'Tap any word to practise from there.'].filter(Boolean).join(' · ');
  renderSheet();
  renderStage();
  renderRecorder();
  renderPerformButton();
  renderBest();
}

function renderStage() {
  const stage = $('stage');
  if (!app.fit) return;
  if (!app.fit.ok) {
    stage.replaceChildren(
      el('p', { class: 'notice', text: `This song needs ${missingNames(app.fit)}, and ${selectedFlute().name} cannot play ${app.fit.missingSteps.length === 1 ? 'that note' : 'those notes'} yet.` }),
      el('button', { class: 'btn primary', onclick: () => { app.tab = 'teach'; renderTabs(); renderTeach(); }, text: 'Teach my flute more notes' }),
    );
    return;
  }
  const s = app.lesson;
  if (s.done) {
    stage.replaceChildren(
      el('div', { class: 'done' },
        el('p', { class: 'done-title', text: 'You played the whole song!' }),
        el('p', { text: s.mistakes ? `${s.mistakes} slip${s.mistakes === 1 ? '' : 's'} along the way. Play it again to make it smoother.` : 'Not a single slip.' }),
        el('button', { class: 'btn primary', onclick: restartLesson, text: 'Play again' })),
    );
    return;
  }
  const note = currentNote(s);
  const prev = s.notes[s.index - 1];
  const next = s.notes[s.index + 1];
  const picture = el('div', { class: 'picture' });
  picture.innerHTML = fluteSvg(note.fingering.holes, { previous: prev?.fingering.holes, overblow: note.fingering.overblow });

  const nextBox = el('div', { class: 'next' });
  if (next) {
    const mini = el('div', { class: 'mini' });
    mini.innerHTML = fluteSvg(next.fingering.holes, { compact: true, label: 'Next fingering' });
    nextBox.append(el('span', { class: 'label', text: 'Next' }), el('span', { class: 'next-name', text: noteLetter(next) }), mini);
  }

  stage.replaceChildren(
    el('div', { class: 'stage-head' },
      el('div', { class: 'note-name', text: noteLetter(note) }),
      el('div', { class: 'note-meta' },
        note.lyric ? el('span', { class: 'lyric', text: `“${note.lyric}”` }) : null,
        el('span', { class: 'beats', text: [solfege(note.step), `${note.beats} beat${note.beats === 1 ? '' : 's'}`, midiName(hzToMidi(note.targetHz))].filter(Boolean).join(' · ') })),
      el('button', { class: 'btn', onclick: hearCurrent, text: 'Hear it' })),
    picture,
    currentStaffRow(note),
    el('div', { class: 'stage-foot' },
      el('div', { class: 'meter-wrap' },
        el('div', { class: 'meter', id: 'learn-meter', role: 'meter', 'aria-label': 'How close you are to the note' },
          el('div', { class: 'zone' }), el('div', { class: 'centre' }), el('div', { class: 'needle', hidden: true })),
        el('div', { class: 'meter-labels', 'aria-hidden': 'true' },
          el('span', { text: 'low' }), el('span', { text: 'on the note' }), el('span', { text: 'high' })),
        el('p', { class: 'hearing', id: 'hear-now', 'aria-live': 'off', text: 'I hear: nothing yet.' })),
      nextBox),
    el('p', { class: 'hint', id: 'learn-hint', 'aria-live': 'polite', 'data-kind': 'info', text: listeningText() }),
  );
  const zone = stage.querySelector('.zone');
  const tol = toleranceOf(s) / METER_RANGE_CENTS;
  zone.style.left = `${50 - tol * 50}%`;
  zone.style.width = `${tol * 100}%`;
  renderSheetState();
  paintVerdicts();
}

// The row of music holding the current note, shown under the flute so the
// fingers and the notes are on screen together.
function currentStaffRow(note) {
  const box = el('div', { class: 'staff-box stage-staff' });
  const width = Math.max(280, ($('stage')?.clientWidth || 640) - 44);
  const row = layoutRows(app.staff, width).find((r) => r.some((p) => p.note.index === note.index));
  if (row) box.innerHTML = staffRowSvg(app.staff, row, { label: 'Music for this part of the song' });
  return box;
}

function staffWidth(node, fallback = 640) {
  return Math.max(280, (node?.clientWidth || fallback) - 8);
}

function renderMeter(meter, cents, tolerance) {
  if (!meter) return;
  const needle = meter.querySelector('.needle');
  if (cents == null) {
    needle.hidden = true;
    return;
  }
  const clamped = Math.max(-METER_RANGE_CENTS, Math.min(METER_RANGE_CENTS, cents));
  needle.hidden = false;
  needle.style.left = `${50 + (clamped / METER_RANGE_CENTS) * 50}%`;
  needle.dataset.ok = String(Math.abs(cents) <= tolerance);
}

function renderSheet() {
  const sheet = $('sheet');
  if (!app.fit?.ok) {
    sheet.replaceChildren();
    return;
  }
  const rows = layoutRows(app.staff, staffWidth(sheet));
  sheet.innerHTML = rows.map((row, i) => `<div class="staff-box">${staffRowSvg(app.staff, row, { label: `Music, part ${i + 1}` })}</div>`).join('');
  renderSheetState();
  paintVerdicts();
}

function onStaffTap(e) {
  const node = e.target.closest?.('.syl');
  if (!node || !app.lesson) return;
  if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  stopPlayAlong();
  stopPerformance();
  app.lesson = jumpTo(app.lesson, Number(node.dataset.index));
  renderStage();
}

function renderSheetState() {
  const index = app.lesson?.index ?? 0;
  document.querySelectorAll('.syl').forEach((node) => {
    const i = Number(node.dataset.index);
    node.classList.toggle('done', i < index);
    node.classList.toggle('current', i === index);
    if (i === index) node.setAttribute('aria-current', 'step');
    else node.removeAttribute('aria-current');
  });
}

// ---------- wiring ----------

function showTab(tab) {
  app.tab = tab;
  if (tab !== 'play') {
    stopPlayAlong();
    stopPerformance();
  }
  if (tab === 'teach') resetTeach(app.teach.holes);
  app.pendingDelete = null;
  renderTabs();
  if (tab === 'play') renderPlay();
  if (tab === 'teach') renderTeach();
  if (tab === 'songs') renderSongs();
}

function wire() {
  let micStateAtPress = null;
  const notePress = () => (micStateAtPress = app.mic.state);
  $('mic-btn').addEventListener('pointerdown', notePress);
  $('mic-btn').addEventListener('keydown', notePress);
  $('mic-btn').addEventListener('click', () => {
    toggleMic(micStateAtPress ?? app.mic.state);
    micStateAtPress = null;
  });
  for (const tab of TABS) $(`tab-${tab}`).addEventListener('click', () => showTab(tab));
  document.addEventListener('visibilitychange', syncWakeLock);
  $('song-select').addEventListener('change', (e) => selectPiece(e.target.value));
  $('bpm').addEventListener('input', (e) => {
    app.bpm = Number(e.target.value);
    $('bpm-out').textContent = `${app.bpm} beats a minute`;
    savePrefs();
  });
  $('restart-btn').addEventListener('click', restartLesson);
  $('easy-mode').addEventListener('change', (e) => {
    app.easy = e.target.checked;
    savePrefs();
    refitLesson(true);
    renderStage();
    renderSheetState();
  });
  for (const id of ['sheet', 'stage']) {
    $(id).addEventListener('click', onStaffTap);
    $(id).addEventListener('keydown', onStaffTap);
  }
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => app.tab === 'play' && app.fit?.ok && (renderSheet(), app.lesson && !app.lesson.done && renderStage()), 200);
  });
  $('perform-btn').addEventListener('click', () => (app.perf ? finishPerformanceNow() : startPerformance()));
  $('hear-line-btn').addEventListener('click', hearLine);
  $('playalong-btn').addEventListener('click', () => (app.playAlong ? stopPlayAlong() : startPlayAlong()));
  $('record-file').addEventListener('change', (e) => {
    checkRecording(e.target.files[0]);
    e.target.value = '';
  });
  for (const id of ['play-setup-btn', 'teach-setup-btn']) $(id).addEventListener('click', setUpTwoFlutes);
  $('add-flute-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('new-flute-name');
    const flute = await addFlute(input.value || `Flute ${app.flutes.length + 1}`);
    input.value = '';
    selectFlute(flute.id);
  });
  $('song-form').addEventListener('submit', submitSong);
  $('practice-download').addEventListener('click', downloadPracticeData);
  $('practice-clear').addEventListener('click', clearPracticeData);
  $('practice-tune').addEventListener('click', tuneToMyPlaying);
  renderPracticeData();
  $('song-form').addEventListener('input', songPreview);
}

async function init() {
  wire();
  startMic(); // the microphone is on from the start; no button needed
  const prefs = loadPrefs();
  app.bpm = Number(prefs.bpm) || app.bpm;
  app.easy = prefs.easy ?? true; // on until notes are caught reliably (Gama, 2026-12-10)
  $('easy-mode').checked = app.easy;
  app.store = await openStore();
  try {
    [app.flutes, app.songs] = await Promise.all([app.store.flutes.list(), app.store.songs.list()]);
  } catch {
    toast('Could not load your flutes and songs. Reload the page to try again.');
  }
  app.pieceId = allPieces().some((p) => p.id === prefs.pieceId) ? prefs.pieceId : app.pieceId;
  app.fluteId = app.flutes.some((f) => f.id === prefs.fluteId) ? prefs.fluteId : app.flutes[0]?.id ?? null;
  resetTeach();
  refitLesson();
  sendPracticeToPc(); // the PC copy is current from the start
  document.body.dataset.ready = 'true';
  renderAll();
  songPreview();
}

init();
