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

/**
 * Autocorrelation pitch detector.
 * @param {Float32Array} buf - time-domain samples (-1..1)
 * @param {number} sampleRate
 * @returns {number} frequency in Hz, or -1 if no clear pitch
 */
function autoCorrelate(buf, sampleRate) {
  const SIZE = buf.length;

  // 1. Reject signal that is too quiet (RMS gate).
  let rms = 0;
  for (let i = 0; i < SIZE; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / SIZE);
  if (rms < 0.01) return -1;

  // 2. Trim leading/trailing samples below a threshold to focus on the signal.
  let r1 = 0;
  let r2 = SIZE - 1;
  const thres = 0.2;
  for (let i = 0; i < SIZE / 2; i++) {
    if (Math.abs(buf[i]) < thres) { r1 = i; break; }
  }
  for (let i = 1; i < SIZE / 2; i++) {
    if (Math.abs(buf[SIZE - i]) < thres) { r2 = SIZE - i; break; }
  }
  const trimmed = buf.slice(r1, r2);
  const n = trimmed.length;
  if (n < 2) return -1;

  // 3. Compute the autocorrelation.
  const c = new Array(n).fill(0);
  for (let lag = 0; lag < n; lag++) {
    for (let i = 0; i < n - lag; i++) {
      c[lag] += trimmed[i] * trimmed[i + lag];
    }
  }

  // 4. Find the first dip, then the peak after it.
  let d = 0;
  while (d < n - 1 && c[d] > c[d + 1]) d++;
  let maxval = -1;
  let maxpos = -1;
  for (let i = d; i < n; i++) {
    if (c[i] > maxval) { maxval = c[i]; maxpos = i; }
  }
  let T0 = maxpos;
  if (T0 <= 0) return -1;

  // 5. Parabolic interpolation around the peak for sub-sample accuracy.
  const x1 = c[T0 - 1] || 0;
  const x2 = c[T0];
  const x3 = c[T0 + 1] || 0;
  const a = (x1 + x3 - 2 * x2) / 2;
  const b = (x3 - x1) / 2;
  if (a) T0 = T0 - b / (2 * a);

  const freq = sampleRate / T0;
  // Human voice realistically lives between ~70 Hz and ~1100 Hz.
  if (freq < 70 || freq > 1100) return -1;
  return freq;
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
    const freq = autoCorrelate(this.buf, this.audioCtx.sampleRate);
    const t = (performance.now() - this.startTime) / 1000;
    if (freq > 0) {
      this.samples.push({ t, freq });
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
