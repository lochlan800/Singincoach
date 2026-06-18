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
4. **Step 2 — Record yourself:** press *Record Yourself Singing It*, sing the
   song, then *Stop & Get Feedback*.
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

The pitch detector uses **autocorrelation** on the microphone's time-domain
signal — a reliable method for monophonic sources like the human voice. From the
detected pitches over time it measures:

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
