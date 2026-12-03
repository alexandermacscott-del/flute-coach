# Bamboo Flute Coach

A free, browser-based coach that teaches a complete beginner to play a 6-hole
bamboo flute. It listens through the microphone, shows which holes
to cover for each note, and waits until it hears the right note before moving
on. The first song is *Jingle Bells* (James Lord Pierpont, 1857, public domain).

Made as part of Alexander's schoolwork with X-Ray Studio.

## For teachers: using it in class

**On a phone or tablet:** open
<https://alexandermacscott-del.github.io/flute-coach/> in Safari (iPhone/iPad)
or Chrome (Android) and allow the microphone. The screen stays on while the
app listens. To get an app icon, use *Share → Add to Home Screen* (iPhone) or
*⋮ → Add to Home screen* (Android).

**On a computer (no install):** open the same link in Chrome, or download
[`dist/flute-coach.html`](dist/flute-coach.html) and open it in Google Chrome
(double-click the file). The whole app is in that one file. Allow the
microphone when Chrome asks.

What a student needs:

- A 6-hole bamboo flute (any key; the app learns the student's flute).
- A phone, tablet or computer with a microphone (built-in is fine). On a
  computer use Chrome; on an iPhone use Safari.
- A fairly quiet room. Headphones are not needed.

The app has three tabs:

| Tab | What the student does |
| --- | --- |
| **Teach my flute** | Sets holes on the flute picture and plays each note once. The app learns what that flute sounds like, so it works with flutes in different keys. |
| **Play a song** | Learns a song note by note, then plays it through. Notes turn green (right), red (flat or too low), turquoise (sharp or too high) or grey (missed), and the student gets a score such as "48 / 51". |
| **Add a song** | Types a new melody as letters (C D E), do-re-mi, or numbers (1 2 3). |

Progress and learned flutes are saved in the browser on that device, so a
student who switches from a computer to a phone teaches the app their flute
again on the phone.

## Suggested lesson sequence

1. **Holding the flute and making a sound.** Blow gently across the
   mouth hole with all holes open until a steady note comes out.
2. **Teach my flute.** Each student teaches the app their own flute, one
   fingering at a time. This is also practice at covering holes fully.
3. **Warm-up.** Play the warm-up notes in *Play a song* until each one is
   recognised.
4. **Jingle Bells, note by note.** The app waits for each note and gives hints
   ("blow softer", "check your holes").
5. **Jingle Bells, played through.** Use the score card to track improvement
   across lessons.
6. **Extension.** Students add a song of their own in *Add a song*.

Learning outcomes: students can name notes by letter and by do-re-mi, finger
the notes of a major scale on a 6-hole flute, control breath to hold a steady
pitch, and hear whether a note is in tune, flat or sharp.

## Troubleshooting

- **No notes detected:** check the microphone permission. Chrome on a
  computer: the lock icon in the address bar. iPhone: the *aA* button, then
  *Website Settings*, then *Microphone*. Android: the icon left of the
  address, then *Permissions*.
- **"Tap to start listening" on a phone:** phones pause the microphone after
  a call or after switching apps. Tap anywhere on the page to carry on.
- **"Hear it" is quiet on an iPhone:** turn the volume up and check the
  silent switch; iPhones play sound more quietly while the microphone is on.
- **Wrong notes:** make sure each hole is fully covered with the flat pad of
  the finger, and blow more softly; overblowing jumps to the higher octave.
- **Different flute:** run *Teach my flute* again for that flute.

## For developers

No build step and no dependencies; plain JavaScript modules.

Run from source by serving the folder over HTTP (modules do not load from
`file://`), then open `index.html`:

```
python3 -m http.server 8000
```

Rebuild the single-file version after changing `src/` (writes
`dist/flute-coach.html` and `docs/index.html`, which GitHub Pages serves):

```
node scripts/build-standalone.mjs
```

Run the tests (Node 20+):

```
npm test
```

`index.html` has no `<html>/<head>` wrapper because it was first hosted as a
Claude Artifact, which adds one; browsers render it fine as is.

### Layout

| Path | Job |
| --- | --- |
| `src/music.js` | Hz/MIDI/cents maths, note and do-re-mi names |
| `src/pitch/yin.js` | YIN pitch estimate for one frame |
| `src/pitch/track.js` | Loudness gate, median smoothing, whole-clip pitch track |
| `src/pitch/listener.js` | Microphone and recording decoding (browser only) |
| `src/flutes.js` | Flute profiles, standard fingerings, calibration |
| `src/starter-flutes.js` | Preset flutes |
| `src/calibrate.js` | Waits for a steady held note during calibration |
| `src/songs/jingle-bells.js` | Melody data and the warm-up |
| `src/songs/parse.js` | Reads typed songs (letters, do-re-mi, numbers) |
| `src/fit.js` | Fits a song to a flute's fingerings |
| `src/lesson.js` | Lesson state machine (live and recorded) |
| `src/segment.js`, `src/judge.js`, `src/performance.js` | Play-through scoring |
| `src/feedback.js` | Beginner hints (blow softer, check holes) |
| `src/synth.js` | "Hear it" tone |
| `src/recorder.js` | Recording a take |
| `src/store.js` | Storage adapters: Artifact database, browser, memory |
| `src/ui/flute-svg.js` | Flute fingering drawing |
| `src/app.js` | Page controller |

### Adding it to a class website

Copy `src/` and `tests/`, then add a storage adapter to `store.js` with the
same `{ list, save, remove }` shape, backed by the site's API and the
signed-in student.
