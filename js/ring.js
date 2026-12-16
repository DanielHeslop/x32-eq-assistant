import { audio } from './audio.js';
import { FeedbackDetector } from './feedback.js';
import { state, save, activeBus, addBus, removeBus, uid, saveProfile } from './store.js';
import * as eq from './eq.js';
import { h, fitCanvas, askText, confirmBox, toast, repeatButton } from './ui.js';
import { loadIntoCurve } from './curve.js';

const BAND_ORDER = [2, 3, 4, 5, 1, 6]; // keep 1 and 6 for low/high shaping when possible
const F_LO = 50, F_HI = 16000;
const DB_TOP = -20, DB_BOT = -120;

let root, busChips, statusEl, alertsBox, listBox, canvas, g, sensSeg;
let visible = false, raf = 0, lastDetect = 0;
const detector = new FeedbackDetector(state.settings.sensitivity);
let alerts = []; // { id, f, level }
let smooth = null;

export function init(el) {
  root = el;
  busChips = h('div', { class: 'chips', style: { flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: '4px' } });
  statusEl = h('div', { class: 'status-line' });
  alertsBox = h('div');
  listBox = h('div', { class: 'card' });
  canvas = h('canvas');
  sensSeg = h('div', { class: 'seg grow' }, ...['low', 'medium', 'high'].map((s) =>
    h('button', { class: state.settings.sensitivity === s ? 'on' : '', onclick: () => setSens(s) }, s[0].toUpperCase() + s.slice(1))));

  root.append(
    h('div', { class: 'row between' }, h('h2', {}, 'Ringing out'),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: newBus }, '＋ Bus'),
        h('button', { class: 'btn sm', onclick: manageBus }, 'Rename'))),
    busChips,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'muted small' }, 'Sensitivity'), sensSeg),
    h('div', { class: 'plot', style: { marginTop: '8px' } }, canvas),
    h('div', { style: { margin: '8px 2px' } }, statusEl),
    alertsBox,
    listBox,
    h('details', { class: 'help' }, h('summary', {}, 'How to ring out a wedge'),
      h('ol', {},
        h('li', {}, 'Choose the bus above. Mute everything else on that bus.'),
        h('li', {}, 'Put one mic where the singer stands, aimed as they would hold it.'),
        h('li', {}, 'Tap Mic. Hold the phone near the wedge, or between wedge and mic.'),
        h('li', {}, 'Slowly raise the mic\'s send to that bus until it just starts to ring, then pull back 3 dB.'),
        h('li', {}, 'When the app shows a frequency, tap Add, dial that cut into the bus EQ, and repeat.'),
        h('li', {}, 'Stop after 3–5 cuts. Beyond that you are carving up the sound; move the wedge or mic or lower the level instead.'),
        h('li', {}, 'Mains: same idea, but cut only what really rings. Every mains cut changes everything the church hears.'))),
  );
  renderBuses();
  renderList();
  renderStatus();
  window.addEventListener('resize', () => visible && layout());
  audio.onChange(() => { renderStatus(); if (audio.running && visible) start(); });
}

export function show() {
  visible = true;
  layout();
  renderBuses(); renderList(); renderAlerts(); renderStatus();
  if (audio.running) start();
}
export function hide() { visible = false; cancelAnimationFrame(raf); }

function setSens(s) {
  state.settings.sensitivity = s; save();
  detector.setSensitivity(s);
  [...sensSeg.children].forEach((b) => b.classList.toggle('on', b.textContent.toLowerCase() === s));
}

// ---- Buses ----
function renderBuses() {
  busChips.replaceChildren(...state.buses.map((b) =>
    h('button', { class: `chip ${b.id === state.activeBus ? 'on' : ''}`, style: { flex: 'none' }, onclick: () => { state.activeBus = b.id; save(); renderBuses(); renderList(); renderAlerts(); drawIdle(); } },
      b.notches.length ? `${b.name} · ${b.notches.length}` : b.name)));
}
async function newBus() {
  const name = await askText('Add a bus', 'Name (e.g. "Wedge 5", "Drum fill", "Choir wedge")', `Wedge ${state.buses.length}`);
  if (!name) return;
  addBus(name);
  renderBuses(); renderList(); renderAlerts();
}
async function manageBus() {
  const bus = activeBus();
  if (!bus) return;
  const del = h('button', { class: 'btn danger block', style: { marginTop: '12px' }, onclick: async (e) => {
    e.target.closest('dialog').close('');
    if (await confirmBox(`Delete “${bus.name}” and its ${bus.notches.length} notch(es)?`, 'Delete', true)) { removeBus(bus.id); renderBuses(); renderList(); renderAlerts(); }
  } }, 'Delete this bus');
  const name = await askText('Rename bus', 'Name', bus.name, del);
  if (!name) return;
  bus.name = name; save();
  renderBuses(); renderList(); renderAlerts();
}

// ---- Suggestion logic ----
export function suggest(bus, fRaw) {
  const f = eq.snapFreq(fRaw);
  let near = null, nd = 1 / 6;
  for (const n of bus.notches) { const d = Math.abs(Math.log2(n.f / f)); if (d < nd) { nd = d; near = n; } }
  if (near) {
    if (near.g <= -6) return { kind: 'max', notch: near, f };
    const moved = nd > 1 / 24;
    return {
      kind: 'deepen', notch: near, band: near.band,
      f: moved ? eq.snapFreq(Math.sqrt(near.f * f)) : near.f,
      g: eq.suggestGain(Math.max(-6, near.g - 1.5)),
      q: moved ? eq.snapQ(6) : near.q,
    };
  }
  const used = new Set(bus.notches.map((n) => n.band));
  const band = BAND_ORDER.find((b) => !used.has(b));
  if (!band) return { kind: 'full', f };
  return { kind: 'new', band, f, g: -3, q: eq.snapQ(8) };
}

// ---- Alerts ----
function renderAlerts() {
  const bus = activeBus();
  alertsBox.replaceChildren(...alerts.map((a) => alertCard(a, bus)));
}

function alertCard(a, bus) {
  const s = bus ? suggest(bus, a.f) : null;
  const close = () => { alerts = alerts.filter((x) => x !== a); renderAlerts(); };
  const card = h('div', { class: 'alert' },
    h('div', { class: 'row between' },
      h('div', {}, h('div', { class: 'muted small' }, 'Feedback at'), h('div', { class: 'big' }, eq.fmtFreq(eq.snapFreq(a.f)))),
      h('button', { class: 'btn sm ghost', onclick: close }, 'Ignore')));
  if (!s) return card;
  if (s.kind === 'max') {
    card.append(h('p', {}, `${bus.name} band ${s.notch.band} already cuts ${eq.fmtFreq(s.notch.f)} by ${eq.fmtGain(s.notch.g)}. Don't go deeper: lower this bus, move the wedge or mic, or check mic technique.`));
    return card;
  }
  if (s.kind === 'full') {
    card.append(h('p', {}, `All 6 bands on ${bus.name} are used. Lower the send, move the wedge or mic, or use the bus graphic EQ insert for this one.`));
    return card;
  }
  // Editable suggestion
  const sug = { f: s.f, g: s.g, q: s.q };
  const line = h('div', { style: { fontSize: '1.1rem', fontWeight: 700, margin: '6px 0' } });
  const upd = () => { line.textContent = `Band ${s.band}: PEQ ${eq.fmtFreq(sug.f)}  ${eq.fmtGain(sug.g)}  Q ${eq.fmtQ(sug.q)}`; };
  upd();
  const qSeg = h('div', { class: 'seg grow' }, ...[6, 8, 10].map((q) => h('button', { class: Math.abs(sug.q - eq.snapQ(q)) < 0.05 ? 'on' : '', onclick: (e) => {
    sug.q = eq.snapQ(q); upd(); [...qSeg.children].forEach((b) => b.classList.toggle('on', b === e.currentTarget));
  } }, `Q ${eq.fmtQ(eq.snapQ(q))}`)));
  card.append(
    h('div', { class: 'muted small' }, s.kind === 'deepen'
      ? `Close to the ${eq.fmtFreq(s.notch.f)} notch on band ${s.band}: deepen it${s.q !== s.notch.q ? ' and widen it a little' : ''}.`
      : `Suggested cut for ${bus.name}:`),
    line,
    h('div', { class: 'row' },
      h('div', { class: 'enc grow', style: { gridTemplateColumns: '44px 1fr 44px', margin: 0 } },
        repeatButton('−', () => { sug.g = Math.max(-15, sug.g - 0.5); upd(); }, 'Deeper cut'),
        h('div', { class: 'val' }, h('span', { class: 'k' }, 'Gain')),
        repeatButton('+', () => { sug.g = Math.min(0, sug.g + 0.5); upd(); }, 'Shallower cut')),
      qSeg),
    h('button', { class: 'btn primary block', style: { marginTop: '8px' }, onclick: () => {
      if (s.kind === 'deepen') Object.assign(s.notch, { f: sug.f, g: sug.g, q: sug.q, at: Date.now() });
      else bus.notches.push({ id: uid(), band: s.band, f: sug.f, g: sug.g, q: sug.q, at: Date.now() });
      save();
      toast(`${bus.name} band ${s.band} → now dial it in on the X32`);
      close(); renderList(); renderBuses();
    } }, s.kind === 'deepen' ? `Update band ${s.band} on ${bus.name}` : `Add to ${bus.name}`));
  return card;
}

// ---- Notch list ----
function renderList() {
  const bus = activeBus();
  if (!bus) { listBox.replaceChildren(h('div', { class: 'empty' }, 'Add a bus to start.')); return; }
  const notches = [...bus.notches].sort((a, b) => a.band - b.band);
  listBox.replaceChildren(
    h('div', { class: 'row between' }, h('h3', {}, `${bus.name} notches`), h('span', { class: 'muted small' }, `${notches.length}/6 bands`)),
    notches.length ? h('div', {}, ...notches.map((n) => h('div', { class: 'list-item' },
      h('span', { class: 'badge' }, n.band),
      h('div', { class: 'main' }, h('div', { class: 'title' }, eq.fmtFreq(n.f)), h('div', { class: 'sub' }, `PEQ  ${eq.fmtGain(n.g)}  Q ${eq.fmtQ(n.q)}`)),
      h('button', { class: 'btn sm ghost', 'aria-label': `Remove ${eq.fmtFreq(n.f)}`, onclick: async () => {
        if (!(await confirmBox(`Remove the ${eq.fmtFreq(n.f)} notch from ${bus.name}? Set band ${n.band} back to 0 dB on the desk too.`, 'Remove', true))) return;
        bus.notches = bus.notches.filter((x) => x !== n); save(); renderList(); renderBuses();
      } }, '✕'))))
      : h('div', { class: 'empty' }, 'No notches yet. Start the mic and slowly bring up the gain.'),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn sm grow', onclick: addManual }, '＋ By ear'),
      h('button', { class: 'btn sm grow', disabled: !notches.length, onclick: () => { loadIntoCurve('bus', busEq(bus), bus.name); window.dispatchEvent(new CustomEvent('go', { detail: 'curve' })); } }, 'Show curve'),
      h('button', { class: 'btn sm grow', disabled: !notches.length, onclick: () => { saveProfile({ name: bus.name, kind: 'bus', mode: 'bus', eq: busEq(bus) }); toast(`Saved ${bus.name} EQ`); } }, 'Save'),
      h('button', { class: 'btn sm danger grow', disabled: !notches.length, onclick: async () => {
        if (!(await confirmBox(`Clear all notches on ${bus.name}?`, 'Clear', true))) return;
        bus.notches = []; save(); renderList(); renderBuses();
      } }, 'Clear')),
  );
  drawIdle();
}

export function busEq(bus) {
  const e = eq.flatBus();
  for (const n of bus.notches) e.bands[n.band - 1] = { on: true, type: 'PEQ', f: n.f, g: n.g, q: n.q };
  return e;
}

async function addManual() {
  const txt = await askText('Add a notch by ear', 'Frequency in Hz (e.g. 2500 or 2.5k)');
  if (!txt) return;
  const m = txt.trim().toLowerCase().replace(',', '.').match(/^([\d.]+)\s*(k|khz|hz)?$/);
  if (!m) { toast('Type a number like 2500 or 2.5k'); return; }
  const f = parseFloat(m[1]) * (m[2] && m[2].startsWith('k') ? 1000 : 1);
  if (!(f >= 20 && f <= 20000)) { toast('Frequency must be 20 Hz – 20 kHz'); return; }
  alerts.unshift({ id: uid(), f, level: 0 });
  renderAlerts();
}

// ---- Live detection ----
function renderStatus(watching = 0) {
  const live = audio.running && visible;
  statusEl.replaceChildren(
    h('span', { class: `led ${live ? (watching ? 'warn' : 'live') : ''}` }),
    h('span', {}, !audio.running ? 'Mic off. Tap Mic to listen for feedback.'
      : watching ? `Watching ${watching} possible ring${watching > 1 ? 's' : ''}…` : 'Listening. No feedback.'));
}

function start() {
  cancelAnimationFrame(raf);
  detector.reset();
  smooth = null;
  let lastWatch = -1;
  const frame = (t) => {
    if (!visible || !audio.running) { renderStatus(); return; }
    const spec = audio.spectrum(t);
    if (spec) {
      if (!smooth || smooth.length !== spec.length) smooth = new Float32Array(spec.length).fill(DB_BOT);
      for (let k = 0; k < spec.length; k++) smooth[k] += (Math.max(DB_BOT, spec[k]) - smooth[k]) * 0.35;
      if (t - lastDetect > 30) {
        lastDetect = t;
        const hits = detector.update(spec, audio.binHz, t);
        if (hits.length) onHits(hits);
        const w = detector.watching(t);
        if (w.length !== lastWatch) { lastWatch = w.length; renderStatus(w.length); }
      }
      drawLive(t);
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

function onHits(hits) {
  for (const hit of hits) {
    alerts = alerts.filter((a) => Math.abs(Math.log2(a.f / hit.f)) > 1 / 12);
    alerts.unshift({ id: uid(), f: hit.f, level: hit.level });
  }
  alerts = alerts.slice(0, 3);
  navigator.vibrate?.(150);
  renderAlerts();
}

// ---- Drawing ----
function layout() { g = fitCanvas(canvas, 170); drawIdle(); }
const xOf = (f) => Math.log(f / F_LO) / Math.log(F_HI / F_LO) * g.w;
const yOf = (db) => (DB_TOP - db) / (DB_TOP - DB_BOT) * g.h;

function base() {
  const c = g.ctx;
  c.fillStyle = '#07090b'; c.fillRect(0, 0, g.w, g.h);
  c.font = '11px system-ui'; c.textBaseline = 'top'; c.textAlign = 'left'; c.lineWidth = 1;
  for (const f of [100, 200, 500, 1000, 2000, 5000, 10000]) {
    const x = Math.round(xOf(f)) + 0.5;
    c.strokeStyle = '#1a1f25'; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, g.h); c.stroke();
    c.fillStyle = '#6b7480'; c.fillText(eq.fmtFreqShort(f), x + 3, g.h - 14);
  }
  // Existing notches on this bus
  const bus = activeBus();
  c.setLineDash([4, 4]);
  for (const n of bus?.notches || []) {
    const x = Math.round(xOf(n.f)) + 0.5;
    c.strokeStyle = '#4fb3ff'; c.beginPath(); c.moveTo(x, 14); c.lineTo(x, g.h - 16); c.stroke();
    c.fillStyle = '#4fb3ff'; c.fillText(String(n.band), x + 3, 2);
  }
  c.setLineDash([]);
}
function drawIdle() { if (!g) return; base(); }

function drawLive(t) {
  base();
  const c = g.ctx, bh = audio.binHz;
  c.strokeStyle = '#ffb020'; c.lineWidth = 1.25;
  c.beginPath();
  const W = Math.round(g.w);
  for (let x = 0; x < W; x++) {
    const f0 = F_LO * Math.pow(F_HI / F_LO, x / W), f1 = F_LO * Math.pow(F_HI / F_LO, (x + 1) / W);
    let k0 = Math.round(f0 / bh), k1 = Math.max(k0, Math.round(f1 / bh));
    let v = -200;
    for (let k = k0; k <= k1 && k < smooth.length; k++) if (smooth[k] > v) v = smooth[k];
    const y = yOf(v);
    x ? c.lineTo(x, y) : c.moveTo(x, y);
  }
  c.stroke();
  // Candidate rings: red bars that fill up as they get close to confirming
  for (const w of detector.watching(t)) {
    const x = xOf(w.f);
    c.fillStyle = `rgba(255,90,82,${0.3 + 0.7 * w.progress})`;
    c.fillRect(x - 3, g.h - 16 - (g.h - 30) * w.progress, 6, (g.h - 30) * w.progress);
  }
  for (const a of alerts) {
    const x = xOf(a.f);
    c.fillStyle = '#ff5a52';
    c.beginPath(); c.moveTo(x, 16); c.lineTo(x - 7, 4); c.lineTo(x + 7, 4); c.closePath(); c.fill();
  }
}
