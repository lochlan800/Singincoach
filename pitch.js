/*
 * pitch.js — Real-time pitch detection using the Web Audio API.
 *
 * Uses an autocorrelation algorithm (the well-known "ACF2+" approach) which is
 * robust for monophonic sources like the human voice. Returns the fundamental
 * frequency in Hz, or -1 when the signal is too quiet/unvoiced to be reliable.
 */

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Convert a frequency in Hz to the nearest MIDI note number (float). */
function freqToMidi(freq) {
  return 69 + 12 * Math.log2(freq / 440);
}

/** Convert a (possibly fractional) MIDI note number back to a frequency in Hz. */
function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Convert a frequency to a readable note name + octave, e.g. "A4". */
function freqToNoteName(freq) {
  if (freq <= 0) return "—";
  const midi = Math.round(freqToMidi(freq));
  const name = NOTE_NAMES[(midi % 12 + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return name + octave;
}

/** How many cents (1/100 of a semitone) the frequency is from the nearest note. */
function centsOff(freq) {
  if (freq <= 0) return 0;
  const midi = freqToMidi(freq);
  return Math.round((midi - Math.round(midi)) * 100);
}

// Realistic vocal-melody range (Hz). Frames outside this are rejected.
const MIN_FREQ = 70;
const MAX_FREQ = 1100;
// Minimum "clarity" (NSDF peak height, 0..1) for a frame to count as a real
// pitch. Higher = stricter; this rejects noise, breath and unvoiced sounds.
const CLARITY_THRESHOLD = 0.88;

/**
 * Pitch detector using the McLeod Pitch Method (MPM).
 *
 * MPM is based on the Normalised Square Difference Function (NSDF). Compared to
 * plain autocorrelation it is markedly more accurate and far less prone to
 * octave errors, and it yields a "clarity" value we can use to discard noisy /
 * unvoiced frames. Reference: McLeod & Wyvill, "A Smarter Way to Find Pitch".
 *
 * @param {Float32Array} buf - time-domain samples (-1..1)
 * @param {number} sampleRate
 * @returns {{freq: number, clarity: number}} freq in Hz (-1 if none), clarity 0..1
 */
function detectPitch(buf, sampleRate) {
  const SIZE = buf.length;
  const none = { freq: -1, clarity: 0 };

  // 1. RMS gate — reject signal that is too quiet to be a real note.
  let rms = 0;
  for (let i = 0; i < SIZE; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / SIZE);
  if (rms < 0.01) return none;

  // Only need lags out to the longest plausible vocal period.
  const maxLag = Math.min(SIZE - 1, Math.ceil(sampleRate / MIN_FREQ));
  const minLag = Math.max(1, Math.floor(sampleRate / MAX_FREQ));

  // 2. Compute the NSDF: n(tau) = 2*r(tau) / m(tau)
  //    r(tau) = sum x[j]*x[j+tau]; m(tau) = sum (x[j]^2 + x[j+tau]^2)
  const nsdf = new Float32Array(maxLag + 1);
  for (let tau = 0; tau <= maxLag; tau++) {
    let acf = 0;
    let div = 0;
    const upper = SIZE - tau;
    for (let i = 0; i < upper; i++) {
      const a = buf[i];
      const b = buf[i + tau];
      acf += a * b;
      div += a * a + b * b;
    }
    nsdf[tau] = div > 0 ? (2 * acf) / div : 0;
  }

  // 3. Find "key maxima": the highest point in each positive lobe of the NSDF.
  //    Start from tau=0 and skip the initial lobe down to the first negative
  //    zero-crossing — starting mid-lobe would skip the true first peak and
  //    cause octave-down errors. The min-frequency limit is applied when
  //    *selecting* a peak below, not here.
  const peaks = [];
  let tau = 0;
  while (tau < maxLag && nsdf[tau] > 0) tau++;
  while (tau < maxLag) {
    if (nsdf[tau] > 0) {
      let localMax = nsdf[tau];
      let localPos = tau;
      while (tau < maxLag && nsdf[tau] > 0) {
        if (nsdf[tau] > localMax) { localMax = nsdf[tau]; localPos = tau; }
        tau++;
      }
      if (localPos >= minLag) peaks.push(localPos);
    } else {
      tau++;
    }
  }
  if (peaks.length === 0) return none;

  // 4. Pick the first peak that clears a threshold relative to the global max.
  //    Choosing the *first* strong peak (not the tallest) avoids octave-down
  //    errors that plague raw autocorrelation.
  let highest = 0;
  for (const p of peaks) if (nsdf[p] > highest) highest = nsdf[p];
  const pickThreshold = 0.9 * highest;
  let chosen = peaks[0];
  for (const p of peaks) {
    if (nsdf[p] >= pickThreshold) { chosen = p; break; }
  }

  // 5. Parabolic interpolation around the chosen peak for sub-sample accuracy.
  const x1 = nsdf[chosen - 1] || 0;
  const x2 = nsdf[chosen];
  const x3 = nsdf[chosen + 1] || 0;
  const a = (x1 + x3 - 2 * x2) / 2;
  const b = (x3 - x1) / 2;
  let period = chosen;
  if (a) period = chosen - b / (2 * a);

  const freq = sampleRate / period;
  const clarity = Math.max(0, Math.min(1, x2));
  if (freq < MIN_FREQ || freq > MAX_FREQ) return none;
  if (clarity < CLARITY_THRESHOLD) return none;
  return { freq, clarity };
}

/**
 * PitchTracker wires up the microphone and emits pitch readings via a callback.
 * Call start() then stop(); samples are collected for later analysis.
 */
class PitchTracker {
  constructor(onPitch) {
    this.onPitch = onPitch;       // (freq, timeSec) => void
    this.samples = [];            // [{ t, freq }] recorded over the session
    this.running = false;
    this.audioCtx = null;
    this.stream = null;
    this.startTime = 0;
  }

  async start() {
    this.samples = [];
    this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false }
    });
    const source = this.audioCtx.createMediaStreamSource(this.stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 2048;
    source.connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.running = true;
    this.startTime = performance.now();
    this._loop();
  }

  _loop() {
    if (!this.running) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    const { freq, clarity } = detectPitch(this.buf, this.audioCtx.sampleRate);
    const t = (performance.now() - this.startTime) / 1000;
    if (freq > 0) {
      this.samples.push({ t, freq, clarity });
    }
    this.onPitch(freq, t);
    requestAnimationFrame(() => this._loop());
  }

  stop() {
    this.running = false;
    if (this.stream) this.stream.getTracks().forEach((tr) => tr.stop());
    if (this.audioCtx) this.audioCtx.close();
    return this.samples;
  }
}
