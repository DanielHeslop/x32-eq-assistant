import { audio, interpPeak } from './audio.js';
import { state, save } from './store.js';
import { h, fitCanvas } from './ui.js';
import { fmtFreq, fmtFreqShort, snapFreq } from './eq.js';

const F_LO = 20, F_HI = 20000;
const DB_TOP = -20, DB_BOT = -120;
// Band sums read higher than single FFT bins, so the 1/3-oct view sits 10 dB higher.
const viewTop = () => (state.settings.rtaView === 'third' ? DB_TOP + 10 : DB_TOP);
const TAU = { fast: 0.04, medium: 0.12, slow: 0.4 }; // seconds
const HOLD_TIME = 1.5, HOLD_FALL = 12;                 // s, dB per second
// ISO 1/3-octave centres 20 Hz – 20 kHz
const THIRDS = Array.from({ length: 31 }, (_, i) => 1000 * Math.pow(2, (i - 17) / 3));
const THIRD_LABELS = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];

let root, canvas, g, peaksBox, overlay, holdBtn;
let visible = false, raf = 0, lastT = 0, lastPeakT = 0;
let cols = null;           // per-pixel-column bin ranges
let colAvg, colHold, colAge;
let binAvg = null;          // per-bin smoothed spectrum (for peak finding)
const bandAvg = new Float32Array(31), bandHold = new Float32Array(31), bandAge = new Float32Array(31);
let peaks = [];
let holdOn = true;

export function init(el) {
  root = el;
  canvas = h('canvas');
  overlay = h('div', { class: 'empty', style: { position: 'absolute', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' } },
    'Tap Mic (top right) to start the analyser.');
  peaksBox = h('div', { class: 'peaks' });
  holdBtn = h('button', { class: 'toggle on', onclick: () => { holdOn = !holdOn; holdBtn.classList.toggle('on', holdOn); resetHold(); } }, 'Hold');

  const s = state.settings;
  const seg = (key, opts) => {
    const el = h('div', { class: 'seg grow' }, ...opts.map(([v, label]) =>
      h('button', { class: s[key] === v ? 'on' : '', onclick: (e) => {
        s[key] = v; save();
        [...el.children].forEach((b) => b.classList.toggle('on', b === e.currentTarget));
        resetHold();
      } }, label)));
    return el;
  };

  root.append(
    h('div', { class: 'row' },
      seg('rtaView', [['line', 'FFT'], ['third', '1/3 oct']]),
      seg('rtaSpeed', [['fast', 'Fast'], ['medium', 'Med'], ['slow', 'Slow']])),
    h('div', { class: 'plot', style: { marginTop: '8px' } }, canvas, overlay),
    h('div', { class: 'row between', style: { marginTop: '8px' } },
      h('h3', {}, 'Strongest peaks'),
      h('div', { class: 'row' }, holdBtn, h('button', { class: 'btn sm', onclick: resetHold }, 'Clear'))),
    peaksBox,
    h('details', { class: 'help' }, h('summary', {}, 'How to use'),
      h('ul', {},
        h('li', {}, 'Hold the phone near the listening position, mic end towards the source.'),
        h('li', {}, 'Use it to find which frequency is sticking out, then try a cut there on the X32. Trust your ears for the final call.'),
        h('li', {}, 'Phone mics are not flat, especially below 100 Hz and above 10 kHz. Levels are relative (dBFS), not SPL.'),
        h('li', {}, 'FFT shows fine detail; 1/3 oct matches a graphic EQ. Pink noise looks flat in 1/3 oct and slopes down in FFT.'))),
  );
  renderPeaks();
  window.addEventListener('resize', () => visible && layout());
  audio.onChange(() => {
    overlay.style.display = audio.running ? 'none' : 'flex';
    if (audio.running) { layout(); resetHold(); if (visible) loop(); }
    else { cancelAnimationFrame(raf); drawIdle(); }
  });
}

export function show() {
  visible = true;
  layout();
  if (audio.running) loop(); else drawIdle();
}
export function hide() { visible = false; cancelAnimationFrame(raf); }

function layout() {
  g = fitCanvas(canvas, Math.min(340, Math.max(240, Math.round(window.innerHeight * 0.4))));
  const W = Math.round(g.w);
  colAvg = new Float32Array(W).fill(DB_BOT);
  colHold = new Float32Array(W).fill(DB_BOT);
  colAge = new Float32Array(W);
  cols = null;
  if (!audio.running) drawIdle();
}

function buildCols() {
  const W = colAvg.length, bh = audio.binHz, n = audio.spec.length;
  cols = new Array(W);
  for (let x = 0; x < W; x++) {
    const f0 = F_LO * Math.pow(F_HI / F_LO, x / W), f1 = F_LO * Math.pow(F_HI / F_LO, (x + 1) / W);
    const k0 = Math.ceil(f0 / bh), k1 = Math.min(n - 1, Math.floor(f1 / bh));
    cols[x] = k1 >= k0 ? { k0, k1 } : { kf: Math.min(n - 2, Math.sqrt(f0 * f1) / bh) };
  }
  if (!binAvg || binAvg.length !== n) binAvg = new Float32Array(n).fill(DB_BOT);
}

function resetHold() {
  colHold?.fill(DB_BOT); colAge?.fill(0);
  bandHold.fill(DB_BOT); bandAge.fill(0);
}

function loop() {
  cancelAnimationFrame(raf);
  lastT = performance.now();
  const frame = (t) => {
    if (!visible || !audio.running) return;
    const dt = Math.min(0.1, (t - lastT) / 1000);
    lastT = t;
    step(t, dt);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

function step(t, dt) {
  const spec = audio.spectrum(t);
  if (!spec) return;
  if (!cols) buildCols();
  const a = 1 - Math.exp(-dt / TAU[state.settings.rtaSpeed]);
  for (let k = 0; k < spec.length; k++) {
    const v = spec[k] > DB_BOT ? spec[k] : DB_BOT;
    binAvg[k] += (v - binAvg[k]) * a;
  }
  if (state.settings.rtaView === 'third') {
    thirds(dt);
    drawThirds();
  } else {
    for (let x = 0; x < cols.length; x++) {
      const c = cols[x];
      let v;
      if (c.kf !== undefined) {
        const i = Math.floor(c.kf), fr = c.kf - i;
        v = binAvg[i] * (1 - fr) + binAvg[i + 1] * fr;
      } else {
        v = binAvg[c.k0];
        for (let k = c.k0 + 1; k <= c.k1; k++) if (binAvg[k] > v) v = binAvg[k];
      }
      colAvg[x] = v;
      holdStep(colHold, colAge, x, v, dt);
    }
    drawLine();
  }
  if (t - lastPeakT > 250) { lastPeakT = t; findPeaks(); renderPeaks(); }
}

function holdStep(hold, age, i, v, dt) {
  if (v >= hold[i]) { hold[i] = v; age[i] = 0; }
  else if ((age[i] += dt) > HOLD_TIME) hold[i] = Math.max(v, hold[i] - HOLD_FALL * dt);
}

function thirds(dt) {
  const bh = audio.binHz, n = binAvg.length;
  for (let b = 0; b < 31; b++) {
    const lo = THIRDS[b] * Math.pow(2, -1 / 6), hi = THIRDS[b] * Math.pow(2, 1 / 6);
    const k0 = Math.max(1, Math.ceil(lo / bh)), k1 = Math.min(n - 1, Math.floor(hi / bh));
    let p = 0;
    if (k1 >= k0) for (let k = k0; k <= k1; k++) p += Math.pow(10, binAvg[k] / 10);
    else p = Math.pow(10, binAvg[Math.max(1, Math.round(THIRDS[b] / bh))] / 10);
    const v = Math.max(DB_BOT, 10 * Math.log10(p + 1e-20));
    bandAvg[b] = v;
    holdStep(bandHold, bandAge, b, v, dt);
  }
}

// Strongest local maxima, at least 1/3 octave apart, that stand out ≥ 6 dB.
function findPeaks() {
  const bh = audio.binHz, n = binAvg.length;
  const kLo = Math.ceil(60 / bh), kHi = Math.min(n - 2, Math.floor(16000 / bh));
  const cands = [];
  const r6 = Math.pow(2, 1 / 6), r3 = Math.pow(2, 1 / 3);
  for (let k = kLo; k <= kHi; k++) {
    const v = binAvg[k];
    if (v <= binAvg[k - 1] || v < binAvg[k + 1] || v < DB_BOT + 15) continue;
    const a0 = Math.max(1, Math.floor(k / r6)), a1 = Math.min(n - 1, Math.ceil(k * r6));
    let isMax = true;
    for (let j = a0; j <= a1 && isMax; j++) if (binAvg[j] > v) isMax = false;
    if (!isMax) continue;
    let lmin = v, rmin = v;
    for (let j = Math.max(1, Math.floor(k / r3)); j < k; j++) if (binAvg[j] < lmin) lmin = binAvg[j];
    for (let j = k + 1; j <= Math.min(n - 1, Math.ceil(k * r3)); j++) if (binAvg[j] < rmin) rmin = binAvg[j];
    const prom = v - Math.max(lmin, rmin);
    if (prom < 6) continue;
    const p = interpPeak(binAvg, k, bh);
    cands.push({ f: p.f, level: p.level, prom });
  }
  cands.sort((a, b) => b.level - a.level);
  peaks = [];
  for (const c of cands) {
    if (peaks.every((p) => Math.abs(Math.log2(c.f / p.f)) > 1 / 3)) peaks.push(c);
    if (peaks.length === 3) break;
  }
}

function renderPeaks() {
  peaksBox.replaceChildren(...[0, 1, 2].map((i) => {
    const p = peaks[i];
    return h('div', { class: 'peak' },
      h('div', { class: 'f' }, p ? fmtFreq(snapFreq(p.f)) : '—'),
      h('div', { class: 'l' }, p ? `${Math.round(p.level)} dB · stands out ${Math.round(p.prom)}` : ' '));
  }));
}

// ---- Drawing ----
const xOf = (f) => Math.log(f / F_LO) / Math.log(F_HI / F_LO) * g.w;
const yOf = (db) => (viewTop() - db) / (DB_TOP - DB_BOT) * g.h;

function grid() {
  const c = g.ctx;
  c.fillStyle = '#07090b';
  c.fillRect(0, 0, g.w, g.h);
  c.lineWidth = 1;
  c.font = '11px system-ui';
  c.textBaseline = 'top';
  c.textAlign = 'left';
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const x = Math.round(xOf(f)) + 0.5;
    c.strokeStyle = f === 100 || f === 1000 || f === 10000 ? '#2a313a' : '#161b21';
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x, g.h); c.stroke();
    if (state.settings.rtaView !== 'third') { c.fillStyle = '#6b7480'; c.fillText(fmtFreqShort(f), x + 3, g.h - 15); }
  }
  for (let db = viewTop() - 10; db > DB_BOT; db -= 10) {
    const y = Math.round(yOf(db)) + 0.5;
    c.strokeStyle = '#161b21';
    c.beginPath(); c.moveTo(0, y); c.lineTo(g.w, y); c.stroke();
    if ((db / 10) % 2 === 0) { c.fillStyle = '#4c5560'; c.fillText(String(db), 3, y + 2); }
  }
}

function drawIdle() { if (g) grid(); }

function drawLine() {
  const c = g.ctx;
  grid();
  const W = colAvg.length;
  c.beginPath();
  c.moveTo(0, g.h);
  for (let x = 0; x < W; x++) c.lineTo(x, yOf(colAvg[x]));
  c.lineTo(W, g.h);
  c.closePath();
  c.fillStyle = 'rgba(255,176,32,0.28)';
  c.fill();
  c.strokeStyle = '#ffb020'; c.lineWidth = 1.5;
  c.beginPath();
  for (let x = 0; x < W; x++) { const y = yOf(colAvg[x]); x ? c.lineTo(x, y) : c.moveTo(x, y); }
  c.stroke();
  if (holdOn) {
    c.strokeStyle = 'rgba(232,234,237,0.75)'; c.lineWidth = 1;
    c.beginPath();
    for (let x = 0; x < W; x++) { const y = yOf(colHold[x]); x ? c.lineTo(x, y) : c.moveTo(x, y); }
    c.stroke();
  }
  drawPeakMarks(false);
}

function drawThirds() {
  const c = g.ctx;
  grid();
  const bw = g.w / 31;
  c.fillStyle = '#ffb020';
  for (let b = 0; b < 31; b++) {
    const y = yOf(bandAvg[b]);
    c.fillRect(b * bw + 1, y, bw - 2, g.h - y);
  }
  if (holdOn) {
    c.fillStyle = '#e8eaed';
    for (let b = 0; b < 31; b++) c.fillRect(b * bw + 1, yOf(bandHold[b]) - 1, bw - 2, 2);
  }
  c.fillStyle = '#e8eaed'; c.font = '11px system-ui'; c.textBaseline = 'top';
  for (let db = viewTop() - 20; db > DB_BOT; db -= 20) c.fillText(String(db), 3, yOf(db) + 2);
  c.fillStyle = '#07090b';
  c.fillRect(0, g.h - 16, g.w, 16);
  c.fillStyle = '#9aa3ad'; c.font = '10px system-ui'; c.textAlign = 'center';
  for (let b = 1; b < 31; b += 3) c.fillText(fmtFreqShort(THIRD_LABELS[b]), b * bw + bw / 2, g.h - 13);
  c.textAlign = 'left';
  drawPeakMarks(true);
}

function drawPeakMarks(thirdView) {
  const c = g.ctx;
  c.font = 'bold 13px system-ui';
  c.textAlign = 'center';
  peaks.forEach((p, i) => {
    let x, top;
    if (thirdView) {
      const b = Math.max(0, Math.min(30, Math.round(Math.log2(p.f / 1000) * 3) + 17));
      x = (b + 0.5) * g.w / 31;
      top = yOf(bandAvg[b]);
    } else { x = xOf(p.f); top = yOf(p.level); }
    const y = Math.max(34, top - 4);
    c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(x, y); c.lineTo(x - 6, y - 9); c.lineTo(x + 6, y - 9); c.closePath(); c.fill();
    const label = `${i + 1}: ${fmtFreqShort(snapFreq(p.f))}`;
    const tx = Math.max(30, Math.min(g.w - 30, x));
    c.fillStyle = 'rgba(0,0,0,0.75)';
    c.fillRect(tx - 30, y - 29, 60, 18);
    c.fillStyle = '#fff';
    c.fillText(label, tx, y - 27);
  });
  c.textAlign = 'left';
}
