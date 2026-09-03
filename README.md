# 🎤 SingCoach — Your Pocket Vocal Coach

A browser-based singing coach. Press a button, it **listens** to a song through
your microphone and maps out the melody's pitch (where it goes high and low),
gives you **coaching tips** for that song, then lets you **record yourself**
singing it and tells you **what to improve**.

Everything runs **on your device** — no servers, no uploads, no install.

## How to use it

1. Open `index.html` in a modern browser (Chrome, Edge, Safari, or Firefox).
   On a phone, just open the file/URL — it works as a mobile web app too.
2. **Step 1 — Analyze a song:** press *Analyze a Song* and play (or sing) the
   melody. Watch the live pitch trail. Press *Stop & Analyze*.
3. Read the song's **vocal map** and coaching tips.
4. **Add the lyrics** (optional): type or paste the words, or use *Capture words
   by voice* where your browser supports it. Each line becomes one teleprompter
   line.
5. **Step 2 — Record yourself:** press *Record Yourself Singing It*. The lyrics
   scroll as a **karaoke-style teleprompter**, highlighting the current line so
   you can read along while you sing. Tap any line to jump the highlight. Then
   *Stop & Get Feedback*.
5. Get a **performance report**: a score, what you did well, and what to work on.

> 💡 Tip: use headphones and a quiet room for the most accurate pitch detection.

## How it works

| File | Role |
|------|------|
| `index.html` | App structure & screens |
| `styles.css` | Styling (dark, mobile-first) |
| `pitch.js` | Real-time pitch detection via the Web Audio API (autocorrelation) |
| `analysis.js` | Turns pitch data into stats + vocal-coach-style feedback |
| `app.js` | UI flow, live visualizer, and wiring |

The pitch detector uses the **McLeod Pitch Method (MPM)** — a normalised
square-difference function applied to the microphone's time-domain signal. It is
considerably more accurate than plain autocorrelation and resistant to octave
errors, and it produces a per-frame **clarity** score so noise and unvoiced
sounds are discarded. The pitch track is then **median-filtered** to remove
stray frames, and the range is computed from **percentiles** (not raw min/max)
so a single bad frame can't distort the result. From the cleaned pitch track it
measures:

- **Range** (lowest → highest note, in semitones)
- **Average pitch** / tessitura
- **Intonation** — how many cents off the nearest true note you are
- **Steadiness** — how much your pitch wobbles within notes (jitter)

Feedback is generated from these real measurements and phrased the way a vocal
coach would.

## Honest limitations

- It detects **one main pitch at a time**, so it works best on a clear vocal
  melody, not a dense full-band mix. For analyzing a *recording*, play it close
  to the mic or sing/hum the melody yourself.
- It coaches **pitch, range, and steadiness** — the measurable fundamentals. It
  does not (yet) judge tone color, vibrato style, lyrics, or rhythm.
- It is an aid for practice, not a replacement for a human teacher.

## Possible next steps

- Save sessions and chart progress over time
- Detect and score **vibrato** and **note timing/rhythm**
- Load a backing track and overlay your pitch against the target melody
- Wrap as an installable PWA / native app
