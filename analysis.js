/*
 * analysis.js — Turns raw pitch samples into musical statistics and
 * human-readable coaching feedback.
 *
 * Everything here is heuristic but grounded in real, measurable properties of
 * the signal: range, average pitch, intonation accuracy (cents off), and
 * stability (jitter). The tips are written like a vocal coach would phrase them.
 */

/** Median of a numeric array (returns 0 for empty). */
function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Value at a percentile (0..1) of a numeric array. */
function percentile(sortedAsc, p) {
  if (!sortedAsc.length) return 0;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.round(p * (sortedAsc.length - 1))));
  return sortedAsc[idx];
}

/**
 * Clean a raw pitch track before computing stats:
 *  - drop low-clarity frames,
 *  - apply a sliding-window median filter on the MIDI values to remove
 *    single-frame spikes and octave-jump errors.
 * Returns an array of cleaned MIDI numbers.
 */
function cleanPitchTrack(samples) {
  // Keep only confident frames (clarity may be undefined on older data).
  const conf = samples.filter((s) => s.clarity == null || s.clarity >= 0.9);
  const src = conf.length >= 5 ? conf : samples;
  const midis = src.map((s) => freqToMidi(s.freq));

  // 5-point median filter — robust against octave errors and glitches.
  const W = 2; // half-window
  const out = [];
  for (let i = 0; i < midis.length; i++) {
    const lo = Math.max(0, i - W);
    const hi = Math.min(midis.length, i + W + 1);
    out.push(median(midis.slice(lo, hi)));
  }
  return out;
}

/** Compute summary stats for one set of pitch samples ([{t, freq, clarity}]). */
function analyzeSamples(samples) {
  if (!samples || samples.length < 5) {
    return { valid: false };
  }

  const midis = cleanPitchTrack(samples);
  if (midis.length < 5) return { valid: false };

  const sortedMidi = [...midis].sort((a, b) => a - b);

  // Range uses the 5th/95th percentile rather than raw min/max, so a single
  // stray frame can't blow up the reported range.
  const loMidi = percentile(sortedMidi, 0.05);
  const hiMidi = percentile(sortedMidi, 0.95);
  const medMidi = median(sortedMidi);

  const minF = midiToFreq(loMidi);
  const maxF = midiToFreq(hiMidi);
  const avgF = midiToFreq(medMidi);

  // Range in semitones (from the robust percentile bounds).
  const rangeSemis = Math.max(0, Math.round(hiMidi - loMidi));

  // Intonation: median absolute distance (in cents) from the nearest note,
  // measured on the cleaned track. Median is robust to outliers.
  const centsErrors = midis.map((m) => Math.abs((m - Math.round(m)) * 100));
  const avgCents = median(centsErrors);

  // Stability: median frame-to-frame pitch wobble (semitones) on the cleaned
  // track — ignores the deliberate jumps between notes via the median.
  const steps = [];
  for (let i = 1; i < midis.length; i++) steps.push(Math.abs(midis[i] - midis[i - 1]));
  const jitter = median(steps);

  const duration = samples[samples.length - 1].t - samples[0].t;

  return {
    valid: true,
    lowNote: freqToNoteName(minF),
    highNote: freqToNoteName(maxF),
    avgNote: freqToNoteName(avgF),
    minF, maxF, avgF,
    rangeSemis,
    avgCents: Math.round(avgCents),
    jitter: +jitter.toFixed(2),
    duration: +duration.toFixed(1),
    sampleCount: midis.length,
  };
}

/** Describe the song's pitch profile and give tips on how to approach it. */
function songTips(stats) {
  const tips = [];
  if (!stats.valid) {
    return ["I couldn't hear a clear melody. Try again in a quieter room, a little louder, and closer to the mic."];
  }

  tips.push(`This melody spans about <strong>${stats.rangeSemis} semitones</strong>, from a low of <strong>${stats.lowNote}</strong> up to <strong>${stats.highNote}</strong>. Its center of gravity sits around <strong>${stats.avgNote}</strong>.`);

  if (stats.rangeSemis >= 14) {
    tips.push("That's a <strong>wide range</strong> — you'll need both solid low support and a relaxed upper register. Warm up across your whole range before attempting it, and plan where you'll transition between chest and head voice.");
  } else if (stats.rangeSemis >= 8) {
    tips.push("A <strong>moderate range</strong> — comfortable for most singers, but watch the jumps. Practice the largest leaps slowly first so your pitch lands cleanly.");
  } else {
    tips.push("A <strong>narrow range</strong> — great for focusing on tone and expression rather than hitting extremes. Make every note count with dynamics and emotion.");
  }

  // High vs low guidance based on where the average sits.
  const avgMidi = freqToMidi(stats.avgF);
  if (avgMidi >= 64) { // ~E4 and up
    tips.push("The melody sits <strong>fairly high</strong>. Keep your jaw loose and avoid pushing — let the high notes feel light and forward rather than 'shouted'. Good breath support is key here.");
  } else if (avgMidi <= 52) { // ~E3 and below
    tips.push("The melody sits <strong>quite low</strong>. Don't press down to reach the bottom — stay relaxed and let the low notes resonate in your chest rather than forcing volume.");
  } else {
    tips.push("The melody sits in a <strong>comfortable middle range</strong> — a great place to focus on clean tone and accurate pitch.");
  }

  tips.push("👂 <strong>Before you sing:</strong> listen to the song a few times and hum the melody. Then sing it on an 'ah' before adding words — this trains pitch memory.");
  return tips;
}

/**
 * Compare the user's performance to the reference song and produce a score
 * plus categorized feedback.
 */
function performanceFeedback(userStats, songStats) {
  const good = [];
  const work = [];

  if (!userStats.valid) {
    return {
      score: 0,
      good: [],
      work: ["I couldn't hear a clear vocal. Sing a bit louder and closer to the mic, then try again."],
    };
  }

  // --- Score components (0-100) ---
  // 1. Intonation (how in-tune): 0 cents = perfect, 50+ cents = poor.
  const intonationScore = clamp(100 - userStats.avgCents * 1.5, 0, 100);
  // 2. Stability (less jitter is better): 0.3 semitone avg wobble ~ good.
  const stabilityScore = clamp(100 - (userStats.jitter - 0.3) * 120, 0, 100);
  // 3. Range coverage vs the song (if we have a reference).
  let rangeScore = 80;
  if (songStats && songStats.valid) {
    const ratio = userStats.rangeSemis / Math.max(songStats.rangeSemis, 1);
    rangeScore = clamp(100 - Math.abs(1 - ratio) * 80, 0, 100);
  }

  const score = Math.round(intonationScore * 0.5 + stabilityScore * 0.3 + rangeScore * 0.2);

  // --- Intonation feedback ---
  if (userStats.avgCents <= 15) {
    good.push(`🎯 <strong>Excellent pitch accuracy.</strong> Your notes averaged just ${userStats.avgCents} cents from perfect — that's professionally tight intonation.`);
  } else if (userStats.avgCents <= 30) {
    good.push(`Your pitch was <strong>mostly accurate</strong> (avg ${userStats.avgCents} cents off). Solid foundation.`);
    work.push("Tighten your intonation by practicing with a piano or tuner app: hold each note and adjust until it 'locks in'. Sustained notes reveal small pitch errors.");
  } else {
    work.push(`Your pitch drifted on average <strong>${userStats.avgCents} cents</strong> from the target notes. Slow down and use a reference pitch — sing scales matching a keyboard note by note until each one rings true.`);
  }

  // --- Stability feedback ---
  if (userStats.jitter <= 0.4) {
    good.push("🎵 <strong>Steady, controlled tone.</strong> Your notes held their pitch well without wobbling.");
  } else if (userStats.jitter <= 0.8) {
    work.push("Your tone wavered a little on held notes. Work on <strong>breath support</strong> — engage from the diaphragm and keep a steady stream of air. Try sustaining single notes for 8+ seconds.");
  } else {
    work.push("Your pitch was <strong>unsteady</strong>, jumping around within notes. This usually means inconsistent breath support or tension. Practice long, even tones and relax your throat and shoulders.");
  }

  // --- Range feedback ---
  if (songStats && songStats.valid) {
    if (userStats.rangeSemis < songStats.rangeSemis - 3) {
      work.push(`You covered ~${userStats.rangeSemis} semitones but the song spans ~${songStats.rangeSemis}. You may be <strong>avoiding the highest or lowest notes</strong>. Do gentle sirens/glides to safely extend your range over time.`);
    } else if (userStats.rangeSemis >= songStats.rangeSemis - 3) {
      good.push(`📏 You covered the song's range well (~${userStats.rangeSemis} of ~${songStats.rangeSemis} semitones). Nice commitment to the full melody.`);
    }
    // Did they sing in the right ballpark octave?
    const diff = freqToMidi(userStats.avgF) - freqToMidi(songStats.avgF);
    if (Math.abs(diff) >= 10 && Math.abs(diff) <= 14) {
      work.push("You appear to be singing <strong>roughly an octave</strong> away from the original. That's totally fine if it suits your voice — just be intentional about it rather than straining to match the recording.");
    }
  }

  if (good.length === 0) {
    good.push("You completed the take — that's the hardest part! Every recording builds your ear and control.");
  }
  if (work.length === 0) {
    work.push("Honestly? Very little. Push yourself with a harder song or add dynamics and emotion to take it from accurate to expressive.");
  }

  return { score, good, work };
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
