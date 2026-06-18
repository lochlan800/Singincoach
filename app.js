/*
 * app.js — UI controller and state machine for SingCoach.
 * Wires the buttons, screens, live pitch visualizer, and analysis together.
 */

const screens = {
  welcome: document.getElementById("screen-welcome"),
  listening: document.getElementById("screen-listening"),
  songResults: document.getElementById("screen-song-results"),
  record: document.getElementById("screen-record"),
  feedback: document.getElementById("screen-feedback"),
};

let songStats = null;     // analysis of the reference song
let tracker = null;       // current PitchTracker
let timerInterval = null;

function show(name) {
  Object.values(screens).forEach((s) => s.classList.remove("active"));
  screens[name].classList.add("active");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- Live pitch visualizer (scrolling pitch trail) ---------- */
function makeVisualizer(canvas) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const history = [];
  const MIDI_MIN = 40, MIDI_MAX = 84; // E2 .. C6

  return {
    push(freq) {
      const midi = freq > 0 ? freqToMidi(freq) : null;
      history.push(midi);
      if (history.length > W) history.shift();
      this.draw();
    },
    reset() { history.length = 0; ctx.clearRect(0, 0, W, H); },
    draw() {
      ctx.clearRect(0, 0, W, H);
      // horizontal note gridlines
      ctx.strokeStyle = "rgba(255,255,255,0.05)";
      ctx.lineWidth = 1;
      for (let m = MIDI_MIN; m <= MIDI_MAX; m += 12) {
        const y = H - ((m - MIDI_MIN) / (MIDI_MAX - MIDI_MIN)) * H;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      // pitch trail
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#4dabff";
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < history.length; i++) {
        const m = history[i];
        if (m == null) { started = false; continue; }
        const x = W - history.length + i;
        const y = H - ((m - MIDI_MIN) / (MIDI_MAX - MIDI_MIN)) * H;
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    },
  };
}

const songViz = makeVisualizer(document.getElementById("pitch-canvas"));
const recViz = makeVisualizer(document.getElementById("rec-canvas"));

/* ---------- Timer helper ---------- */
function startTimer(el) {
  const t0 = performance.now();
  timerInterval = setInterval(() => {
    el.textContent = ((performance.now() - t0) / 1000).toFixed(1) + "s";
  }, 100);
}
function stopTimer() { clearInterval(timerInterval); }

/* ---------- Generic capture flow ---------- */
async function beginCapture({ noteEl, freqEl, viz }) {
  viz.reset();
  tracker = new PitchTracker((freq) => {
    if (freq > 0) {
      noteEl.textContent = freqToNoteName(freq);
      const cents = centsOff(freq);
      freqEl.textContent = `${freq.toFixed(1)} Hz · ${cents >= 0 ? "+" : ""}${cents}¢`;
    }
    viz.push(freq);
  });
  try {
    await tracker.start();
  } catch (err) {
    alert("Microphone access is required. Please allow it and try again.\n\n(" + err.message + ")");
    return false;
  }
  return true;
}

/* ---------- Render helpers ---------- */
function renderStats(containerId, stats) {
  const el = document.getElementById(containerId);
  if (!stats.valid) { el.innerHTML = ""; return; }
  const cells = [
    ["Lowest note", stats.lowNote],
    ["Highest note", stats.highNote],
    ["Range", stats.rangeSemis + " semitones"],
    ["Avg pitch", stats.avgNote],
    ["Pitch accuracy", stats.avgCents + "¢ off"],
    ["Steadiness", stats.jitter <= 0.4 ? "Very steady" : stats.jitter <= 0.8 ? "Fairly steady" : "Wavery"],
  ];
  el.innerHTML = cells.map(([lbl, val]) =>
    `<div class="stat"><div class="val">${val}</div><div class="lbl">${lbl}</div></div>`
  ).join("");
}

function renderList(id, items) {
  document.getElementById(id).innerHTML = items.map((t) => `<li>${t}</li>`).join("");
}

/* ====================== EVENT WIRING ====================== */

// Step 1: analyze song
document.getElementById("btn-analyze-song").addEventListener("click", async () => {
  show("listening");
  const ok = await beginCapture({
    noteEl: document.getElementById("live-note"),
    freqEl: document.getElementById("live-freq"),
    viz: songViz,
  });
  if (!ok) { show("welcome"); return; }
  startTimer(document.getElementById("listen-timer"));
});

document.getElementById("btn-stop-song").addEventListener("click", () => {
  stopTimer();
  const samples = tracker.stop();
  songStats = analyzeSamples(samples);
  renderStats("song-stats", songStats);
  renderList("song-tips", songTips(songStats));
  show("songResults");
});

// Move to recording
document.getElementById("btn-goto-record").addEventListener("click", () => show("record"));
document.getElementById("btn-restart-song").addEventListener("click", () => show("welcome"));

// Step 2: record yourself
function startRecording() {
  document.getElementById("btn-record").classList.add("hidden");
  document.getElementById("btn-stop-record").classList.remove("hidden");
  beginCapture({
    noteEl: document.getElementById("rec-note"),
    freqEl: document.getElementById("rec-freq"),
    viz: recViz,
  }).then((ok) => {
    if (!ok) {
      document.getElementById("btn-record").classList.remove("hidden");
      document.getElementById("btn-stop-record").classList.add("hidden");
      return;
    }
    startTimer(document.getElementById("rec-timer"));
  });
}

document.getElementById("btn-record").addEventListener("click", startRecording);

document.getElementById("btn-stop-record").addEventListener("click", () => {
  stopTimer();
  const samples = tracker.stop();
  const userStats = analyzeSamples(samples);
  renderStats("rec-stats", userStats);

  const fb = performanceFeedback(userStats, songStats);
  // animate the score ring
  const ring = document.getElementById("score-ring");
  ring.style.setProperty("--pct", (fb.score / 100 * 360) + "deg");
  document.getElementById("score-number").textContent = fb.score;
  renderList("feedback-good", fb.good);
  renderList("feedback-work", fb.work);

  document.getElementById("btn-record").classList.remove("hidden");
  document.getElementById("btn-stop-record").classList.add("hidden");
  show("feedback");
});

// Feedback navigation
document.getElementById("btn-retry").addEventListener("click", () => {
  show("record");
});
document.getElementById("btn-newsong").addEventListener("click", () => {
  songStats = null;
  show("welcome");
});
