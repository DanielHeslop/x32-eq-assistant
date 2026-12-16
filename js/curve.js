import * as eq from './eq.js';
import { state, save, saveProfile, clone } from './store.js';
import { h, encoder, fitCanvas, askText, confirmBox, toast } from './ui.js';

const DB_RANGE = 18;
const PART_COLORS = ['#7d8794', '#4fb3ff', '#5ad17a', '#c792ea', '#ff8a65', '#f06292', '#4dd0e1'];
let root, canvas, g, freqs, sel = 1, editorBox, tableBox, titleEl, modeSeg, chipsBox;

const cur = () => (state.curve.mode === 'channel' ? state.curve.channel : state.curve.bus);

// Public: load an EQ into the curve view (from presets, problems, saved, ring-out).
export function loadIntoCurve(mode, eqData, name = '') {
  state.curve.mode = mode;
  state.curve[mode] = clone(eqData);
  state.curve.loadedName = name;
  sel = mode === 'channel' && eqData.hpf?.on ? 0 : 1;
  save();
  if (root) render();
}

// Public: put one suggested band onto the current channel curve.
export function addBandToChannel(b, bandNo) {
  state.curve.mode = 'channel';
  state.curve.channel.bands[bandNo - 1] = clone(b);
  sel = bandNo;
  save();
  if (root) render();
}

export function init(el) {
  root = el;
  titleEl = h('div', { class: 'muted small' });
  modeSeg = h('div', { class: 'seg' },
    h('button', { onclick: () => setMode('channel') }, 'Channel'),
    h('button', { onclick: () => setMode('bus') }, 'Bus / Main'));
  canvas = h('canvas');
  chipsBox = h('div', { class: 'chips band-chips' });
  editorBox = h('div', { class: 'card' });
  tableBox = h('div', { class: 'card' });

  const plot = h('div', { class: 'plot' }, canvas);
  plot.addEventListener('pointerdown', onDrag);
  plot.addEventListener('pointermove', onDrag);

  root.append(
    modeSeg,
    h('div', { class: 'row between', style: { margin: '8px 2px' } }, titleEl),
    plot,
    h('p', { class: 'muted small' }, 'Drag a numbered dot, or use the controls below.'),
    chipsBox,
    editorBox,
    tableBox,
    h('div', { class: 'row' },
      h('button', { class: 'btn primary grow', onclick: saveAs }, 'Save as…'),
      h('button', { class: 'btn grow', onclick: resetFlat }, 'Reset flat')),
    h('details', { class: 'help' }, h('summary', {}, 'Notes on accuracy'),
      h('ul', {},
        h('li', {}, 'Frequencies snap to the X32\'s 201 knob positions, so you may see 991 Hz rather than 1 kHz: that is the nearest value the desk can set.'),
        h('li', {}, 'Bells (PEQ), cuts and shelves follow the standard filter shapes the X32 uses. VEQ is drawn as a PEQ, so treat it as approximate.'),
        h('li', {}, 'Low cut is drawn at 12 dB/oct. If your desk shows a slope option, set the same here.'),
        h('li', {}, 'If your desk only offers shelves and cuts on the outer bands, keep LShv/LCut on band 1 and HShv/HCut on the last band.'))),
  );
  window.addEventListener('resize', () => !root.hidden && draw());
}

export function show() { render(); }

function setMode(m) { state.curve.mode = m; sel = 1; save(); render(); }

function render() {
  const ch = state.curve.mode === 'channel';
  modeSeg.children[0].classList.toggle('on', ch);
  modeSeg.children[1].classList.toggle('on', !ch);
  titleEl.textContent = state.curve.loadedName ? `Loaded: ${state.curve.loadedName}` : 'Not saved yet';
  if (ch && sel > 4) sel = 4;
  if (!ch && sel === 0) sel = 1;
  g = fitCanvas(canvas, 240);
  freqs = eq.logFreqs(Math.round(g.w));
  renderChips();
  renderEditor();
  renderTable();
  draw();
}

function renderChips() {
  const e = cur();
  chipsBox.replaceChildren();
  if (e.hpf) chipsBox.append(h('button', { class: `chip ${sel === 0 ? 'on' : ''} ${e.hpf.on ? '' : 'off'}`, onclick: () => { sel = 0; render(); } }, 'LoCut'));
  e.bands.forEach((b, i) => chipsBox.append(
    h('button', { class: `chip ${sel === i + 1 ? 'on' : ''} ${b.on ? '' : 'off'}`, onclick: () => { sel = i + 1; render(); } }, `${i + 1}`)));
}

function changed() { state.curve.loadedName && !state.curve.loadedName.endsWith(' (edited)') && (state.curve.loadedName += ' (edited)'); save(); renderChips(); renderTable(); draw(); titleEl.textContent = state.curve.loadedName ? `Loaded: ${state.curve.loadedName}` : 'Not saved yet'; }

function onOff(obj) {
  const t = h('button', { class: `toggle ${obj.on ? 'on' : ''}`, onclick: () => { obj.on = !obj.on; t.classList.toggle('on', obj.on); t.textContent = obj.on ? 'ON' : 'OFF'; changed(); } }, obj.on ? 'ON' : 'OFF');
  return t;
}

function renderEditor() {
  const e = cur();
  editorBox.replaceChildren();
  if (sel === 0) {
    const hp = e.hpf;
    const slope = h('select', { onchange: () => { hp.slope = +slope.value; changed(); } },
      ...[6, 12, 18, 24].map((s) => h('option', { value: s, selected: hp.slope === s }, `${s} dB/oct`)));
    editorBox.append(
      h('div', { class: 'row between' }, h('h3', {}, 'Low cut (HPF)'), onOff(hp)),
      encoder({ label: 'Freq', steps: 100, getIndex: () => eq.hpfIndex(hp.f), setIndex: (i) => { hp.f = eq.hpfAt(i); changed(); }, fmt: () => eq.fmtFreq(hp.f) }).el,
      h('label', { class: 'lbl' }, 'Slope (only if your desk shows one; 12 is a safe guess)'), slope);
    return;
  }
  const b = e.bands[sel - 1];
  const typeSeg = h('div', { class: 'seg', style: { marginTop: '8px' } },
    ...eq.TYPES.map((t) => h('button', { class: b.type === t ? 'on' : '', onclick: () => { b.type = t; changed(); renderEditor(); } }, t)));
  editorBox.append(
    h('div', { class: 'row between' }, h('h3', {}, `Band ${sel}`), h('span', { class: 'muted small' }, eq.TYPE_HELP[b.type]), onOff(b)),
    typeSeg,
    encoder({ label: 'Freq', steps: 200, getIndex: () => eq.freqIndex(b.f), setIndex: (i) => { b.f = eq.freqAt(i); changed(); }, fmt: () => eq.fmtFreq(b.f) }).el);
  if (eq.usesGain(b.type)) editorBox.append(
    encoder({ label: 'Gain', steps: 120, getIndex: () => Math.round((b.g + 15) * 4), setIndex: (i) => { b.g = i / 4 - 15; changed(); }, fmt: () => eq.fmtGain(b.g) }).el);
  if (eq.usesQ(b.type)) editorBox.append(
    encoder({ label: 'Q (right = wider)', steps: 71, getIndex: () => eq.qIndex(b.q), setIndex: (i) => { b.q = eq.qAt(i); changed(); }, fmt: () => eq.fmtQ(b.q) }).el);
}

function renderTable() {
  const e = cur();
  const rows = [];
  if (e.hpf) rows.push(h('tr', {}, h('td', {}, 'Low cut'), h('td', { class: 'num' }, e.hpf.on ? `${eq.fmtFreq(e.hpf.f)}` : 'off')));
  e.bands.forEach((b, i) => rows.push(h('tr', {}, h('td', {}, `${i + 1}`),
    h('td', { class: `num ${b.g < 0 ? 'cut' : b.g > 0 ? 'boost' : ''}` }, b.on ? eq.describeBand(b) : 'off'))));
  tableBox.replaceChildren(h('h3', {}, 'Dial this in on the X32'), h('table', { class: 'eq' }, h('tbody', {}, rows)));
}

// ---- Drawing ----
const xOf = (f) => Math.log(f / 20) / Math.log(1000) * g.w;
const fOf = (x) => 20 * Math.pow(1000, Math.max(0, Math.min(1, x / g.w)));
const yOf = (db) => g.h / 2 - db / DB_RANGE * (g.h / 2 - 10);
const dbOf = (y) => (g.h / 2 - y) / (g.h / 2 - 10) * DB_RANGE;

function draw() {
  if (!g) return;
  const c = g.ctx, e = cur();
  c.fillStyle = '#07090b';
  c.fillRect(0, 0, g.w, g.h);
  drawGrid(c);
  const { total, parts } = eq.response(e, freqs);
  // Individual bands, faint
  parts.forEach((p, i) => {
    const bandNo = e.hpf ? i : i + 1;
    c.strokeStyle = PART_COLORS[bandNo % PART_COLORS.length];
    c.globalAlpha = bandNo === sel ? 0.9 : 0.35;
    c.lineWidth = 1.5;
    line(c, p);
  });
  c.globalAlpha = 1;
  // Combined
  c.fillStyle = 'rgba(255,176,32,0.12)';
  c.beginPath(); c.moveTo(0, yOf(0));
  for (let i = 0; i < total.length; i++) c.lineTo(i, yOf(clampDb(total[i])));
  c.lineTo(g.w, yOf(0)); c.closePath(); c.fill();
  c.strokeStyle = '#ffb020'; c.lineWidth = 3;
  line(c, total);
  // Handles
  handles().forEach((hd) => {
    c.beginPath();
    c.arc(hd.x, hd.y, hd.n === sel ? 13 : 10, 0, Math.PI * 2);
    c.fillStyle = hd.on ? (hd.n === sel ? '#ffb020' : '#e8eaed') : '#555';
    c.fill();
    c.fillStyle = '#000';
    c.font = 'bold 12px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(hd.n === 0 ? 'L' : String(hd.n), hd.x, hd.y + 0.5);
  });
}
const clampDb = (v) => Math.max(-DB_RANGE - 2, Math.min(DB_RANGE + 2, v));
function line(c, arr) {
  c.beginPath();
  for (let i = 0; i < arr.length; i++) { const y = yOf(clampDb(arr[i])); i ? c.lineTo(i, y) : c.moveTo(i, y); }
  c.stroke();
}
function drawGrid(c) {
  c.lineWidth = 1;
  c.font = '11px system-ui'; c.fillStyle = '#6b7480'; c.textBaseline = 'top'; c.textAlign = 'left';
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    const x = Math.round(xOf(f)) + 0.5;
    c.strokeStyle = f === 100 || f === 1000 || f === 10000 ? '#2a313a' : '#1a1f25';
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x, g.h); c.stroke();
    c.fillText(eq.fmtFreqShort(f), x + 3, g.h - 15);
  }
  for (const db of [-15, -10, -5, 0, 5, 10, 15]) {
    const y = Math.round(yOf(db)) + 0.5;
    c.strokeStyle = db === 0 ? '#3a434e' : '#1a1f25';
    c.beginPath(); c.moveTo(0, y); c.lineTo(g.w, y); c.stroke();
    if (db) c.fillText(`${db > 0 ? '+' : ''}${db}`, 3, y + 2);
  }
}
function handles() {
  const e = cur(), out = [];
  if (e.hpf) out.push({ n: 0, x: xOf(e.hpf.f), y: yOf(-3), on: e.hpf.on });
  e.bands.forEach((b, i) => out.push({ n: i + 1, x: xOf(b.f), y: yOf(eq.usesGain(b.type) ? b.g : 0), on: b.on }));
  return out;
}

let dragging = null;
function onDrag(ev) {
  const r = canvas.getBoundingClientRect();
  const x = ev.clientX - r.left, y = ev.clientY - r.top;
  if (ev.type === 'pointerdown') {
    let best = null, bd = 44;
    for (const hd of handles()) { const d = Math.hypot(hd.x - x, hd.y - y); if (d < bd) { bd = d; best = hd; } }
    if (!best) return;
    dragging = best.n; sel = best.n;
    canvas.setPointerCapture?.(ev.pointerId);
    const end = () => { dragging = null; renderEditor(); renderChips(); };
    canvas.parentElement.addEventListener('pointerup', end, { once: true });
    canvas.parentElement.addEventListener('pointercancel', end, { once: true });
    renderChips(); renderEditor();
    return;
  }
  if (dragging == null || !(ev.buttons || ev.pointerType === 'touch')) return;
  const e = cur();
  if (dragging === 0) { e.hpf.f = eq.snapHpf(fOf(x)); }
  else {
    const b = e.bands[dragging - 1];
    b.f = eq.snapFreq(fOf(x));
    if (eq.usesGain(b.type)) b.g = eq.snapGain(Math.max(-15, Math.min(15, dbOf(y))), 0.5);
  }
  changed();
}

async function saveAs() {
  const isCh = state.curve.mode === 'channel';
  const kind = isCh ? 'person' : 'bus';
  const base = (state.curve.loadedName || '').replace(/ \(edited\)$/, '').replace(/^.*: /, '');
  const name = await askText(isCh ? 'Save channel EQ' : 'Save bus EQ', isCh ? 'Singer / speaker name (e.g. "Pastor Mike – headset")' : 'Bus name (e.g. "Wedge 2")', base);
  if (!name) return;
  const exists = state.profiles.find((p) => p.name.toLowerCase() === name.toLowerCase() && p.kind === kind);
  if (exists && !(await confirmBox(`Replace the saved EQ for “${name}”?`, 'Replace'))) return;
  saveProfile({ name, kind, mode: state.curve.mode, eq: cur() });
  state.curve.loadedName = name;
  save();
  render();
  toast(`Saved “${name}”`);
}

async function resetFlat() {
  if (!(await confirmBox('Reset this curve to flat?', 'Reset'))) return;
  const m = state.curve.mode;
  state.curve[m] = m === 'channel' ? eq.flatChannel() : eq.flatBus();
  state.curve.loadedName = '';
  save();
  render();
}
