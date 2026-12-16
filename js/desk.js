// Desk Listen: read the X32's own RTA for a vocal channel and suggest EQ from it.
// READ-ONLY: the only thing ever written to the desk is the RTA source, after the user confirms.
import { X32Client, getTransport, keepAwake, rtaSourceForChannel, describeRtaSource, describeStatSource, RTA_FREQS } from './x32.js';
import { ListenAverager, suggest, VOICE_TYPES } from './match.js';
import * as eq from './eq.js';
import { state, save, saveProfile } from './store.js';
import { h, fitCanvas, confirmBox, toast, askText } from './ui.js';
import { loadIntoCurve } from './curve.js';

const RELEASES = 'https://github.com/DanielHeslop/x32-eq-assistant/releases/latest';
const GUIDE = 'https://github.com/DanielHeslop/x32-eq-assistant/blob/main/docs/DESK-SETUP.md';

let root, visible = false;
let client = null, names = [], prefs = null, info = null;
let lastFrame = null, lastFrameAt = 0, raf = 0;
const hold = new Float32Array(100).fill(-128), holdAge = new Float32Array(100);
let listening = null;   // { avg: ListenAverager, until, total, timer }
let result = null;      // { r, current, ch, type, prefs, at }
let busy = '';

const S = () => {
  state.settings.desk ||= { ip: '', ch: 1, types: {}, prevSource: null };
  return state.settings.desk;
};
const chType = (ch) => S().types[ch] || 'male';
const connected = () => client && (client.state === 'connected' || client.state === 'lost');
const pad2 = (n) => String(n).padStart(2, '0');
const chLabel = (ch) => `Ch ${pad2(ch)}${names[ch - 1]?.name ? ` · ${names[ch - 1].name}` : ''}`;

// ---------- Lifecycle ----------
export function init(el) { root = el; render(); }
export function show() { visible = true; render(); startLive(); }
export function hide() { visible = false; cancelAnimationFrame(raf); if (!listening) { client?.stopRta(); keepAwake(false); } }

function render() {
  if (!root) return;
  if (!getTransport()) { root.replaceChildren(...webOnly()); return; }
  root.replaceChildren(...[connectCard(), ...(connected() ? [channelCard(), sourceCard(), liveCard(), listenCard(), resultCard()] : [setupHint()])].filter(Boolean));
  if (visible && connected()) startLive();
}

// ---------- Browser (no UDP) ----------
function webOnly() {
  return [
    h('h2', {}, 'Desk Listen'),
    h('div', { class: 'card' },
      h('p', {}, 'Desk Listen reads the X32\'s own analyser over the network. Web browsers can\'t talk to the desk, so this part needs the Android app.'),
      h('a', { class: 'btn primary block', href: RELEASES, target: '_blank', rel: 'noopener' }, 'Get the Android app'),
      h('p', { class: 'muted small' }, 'Everything else in this web version (RTA, Ring-out, Vocals, Curve, Saved) keeps working with the phone mic.')),
    h('a', { class: 'btn block', href: GUIDE, target: '_blank', rel: 'noopener' }, 'Desk network setup guide'),
  ];
}
function setupHint() {
  return h('details', { class: 'help' }, h('summary', {}, 'First time? Network setup'),
    h('ol', {},
      h('li', {}, 'A Wi-Fi router must be plugged into the X32\'s rear "Remote" network port.'),
      h('li', {}, 'On the X32: SETUP → Network. Note the IP address (or set one that matches the router).'),
      h('li', {}, 'Join this phone to that router\'s Wi-Fi, type the IP above and tap Connect.')),
    h('a', { href: GUIDE, target: '_blank', rel: 'noopener' }, 'Full step-by-step guide'));
}

// ---------- Connect ----------
function connectCard() {
  const ip = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'e.g. 192.168.1.64', value: S().ip, autocomplete: 'off', 'aria-label': 'Desk IP address' });
  const st = client?.state || 'off';
  const led = st === 'connected' ? 'live' : st === 'lost' ? 'warn' : '';
  const text = {
    off: 'Not connected. The rest of the app works without a desk.',
    connecting: busy || 'Connecting…',
    connected: info ? `Connected: ${info.name || 'X32'} · ${info.model || ''} · firmware ${info.firmware || '?'}` : 'Connected',
    lost: 'Lost contact with the desk. Retrying… (check Wi-Fi)',
  }[st];
  const btn = connected()
    ? h('button', { class: 'btn danger', onclick: disconnect }, 'Disconnect')
    : h('button', { class: 'btn primary', disabled: st === 'connecting', onclick: () => connect(ip.value) }, 'Connect');
  return h('div', { class: 'card' },
    h('div', { class: 'row between' }, h('h2', {}, 'Desk Listen'), h('span', { class: 'muted small' }, 'read-only')),
    h('label', { class: 'lbl' }, 'X32 IP address'),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, ip), btn),
    h('div', { class: 'status-line', style: { marginTop: '8px' } }, h('span', { class: `led ${led}` }), h('span', {}, text)),
    client?.boundToWifi === false && connected() ? h('p', { class: 'muted small' }, '⚠ Could not pin traffic to Wi-Fi. If it drops, turn off mobile data while connected.') : null);
}

async function connect(ipRaw) {
  const ip = ipRaw.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) { toast('Type the desk IP like 192.168.1.64'); return; }
  S().ip = ip; save();
  client = new X32Client(getTransport());
  client.onChange(() => render());
  busy = 'Connecting…';
  render();
  try {
    info = await client.connect(ip);
    busy = 'Reading channel names…';
    render();
    names = await client.readNames((n) => { busy = `Reading channel names… ${n}/32`; if (n % 8 === 0) render(); });
    prefs = await client.readRtaPrefs();
    busy = '';
    render();
    toast('Connected to the desk');
  } catch (e) {
    busy = '';
    client = null;
    render();
    alert(e.message || String(e));
  }
}

async function disconnect() {
  if (!client) return;
  const prev = S().prevSource;
  if (prev != null && prefs && prefs.source !== prev && client.state === 'connected') {
    if (await confirmBox(`Put the desk's RTA back to ${describeRtaSource(prev)} (what it showed before) before disconnecting?`, 'Restore')) await restoreSource();
  }
  cancelListen();
  await client.disconnect();
  keepAwake(false);
  client = null; info = null; prefs = null;
  render();
}

// ---------- Channel & voice type ----------
function channelCard() {
  const sel = h('select', { 'aria-label': 'Vocal channel', onchange: () => { S().ch = +sel.value; save(); result = null; render(); } },
    ...Array.from({ length: 32 }, (_, i) => h('option', { value: i + 1, selected: S().ch === i + 1 }, chLabel(i + 1))));
  const ch = S().ch;
  return h('div', { class: 'card' },
    h('h3', {}, 'Vocal channel'),
    sel,
    h('label', { class: 'lbl' }, 'Voice type (sets the target sound)'),
    h('div', { class: 'grid2' }, ...VOICE_TYPES.map(([id, label]) =>
      h('button', { class: `btn ${chType(ch) === id ? 'primary' : ''}`, onclick: () => { S().types[ch] = id; save(); if (result) runAnalysis(result.avgResult, result.current); render(); } }, label))));
}

// ---------- RTA source (the one setting this app may change) ----------
function sourceCard() {
  const ch = S().ch;
  const want = rtaSourceForChannel(ch);
  const ok = prefs?.source === want;
  const prev = S().prevSource;
  const details = prefs ? [
    `Desk RTA source: ${prefs.source == null ? 'unknown' : describeRtaSource(prefs.source)}`,
    `Position: ${prefs.pos == null ? 'unknown' : prefs.pos === 'post' ? 'post-EQ' : 'pre-EQ'}`,
    `Detector: ${prefs.det || '?'} · Decay: ${prefs.decay ? prefs.decay.toFixed(2) : '?'}`,
    prefs.statSource != null ? `Desk status reports: ${describeStatSource(prefs.statSource)}` : null,
  ].filter(Boolean) : ['Reading desk RTA settings…'];
  return h('div', { class: 'card' },
    h('div', { class: 'row between' }, h('h3', {}, 'Desk RTA'), h('span', { class: `badge`, style: { color: ok ? 'var(--ok)' : 'var(--danger)' } }, ok ? 'on this channel' : 'other source')),
    ...details.map((d) => h('div', { class: 'muted small' }, d)),
    prefs?.autogain ? h('p', { class: 'small', style: { color: 'var(--danger)' } }, '⚠ RTA auto-gain is on. It may change levels while you listen; results are still usable but turn it off on the desk if you can.') : null,
    !ok ? h('button', { class: 'btn primary block', style: { marginTop: '8px' }, onclick: () => pointAt(ch) }, `Point desk RTA at ${chLabel(ch)}`) : null,
    prev != null && prefs?.source !== prev ? h('button', { class: 'btn block', style: { marginTop: '8px' }, onclick: restoreSource }, `Restore previous source (${describeRtaSource(prev)})`) : null,
    h('button', { class: 'btn sm ghost', style: { marginTop: '6px' }, onclick: async () => { prefs = await client.readRtaPrefs(); render(); } }, 'Re-read desk settings'));
}

async function pointAt(ch) {
  const want = rtaSourceForChannel(ch);
  const cur = prefs?.source;
  const okd = await confirmBox(
    `This changes the X32's RTA source to ${chLabel(ch)}. The RTA on the desk's own screen will show this channel too. ` +
    `It doesn't change any sound. Current source: ${cur == null ? 'unknown' : describeRtaSource(cur)}. You can restore it afterwards.`, 'Change RTA source');
  if (!okd) return;
  if (cur != null && S().prevSource == null) { S().prevSource = cur; save(); }
  const back = await client.setRtaSource(want);
  prefs = await client.readRtaPrefs();
  render();
  toast(back === want ? `Desk RTA now on ${chLabel(ch)}` : 'The desk did not confirm the change. VERIFY ON THE DESK.');
}

async function restoreSource() {
  const prev = S().prevSource;
  if (prev == null || !client) return;
  await client.setRtaSource(prev);
  prefs = await client.readRtaPrefs();
  if (prefs?.source === prev) { S().prevSource = null; save(); toast(`RTA source restored to ${describeRtaSource(prev)}`); }
  else toast('Restore not confirmed by the desk. Check the RTA screen on the X32.');
  render();
}

// ---------- Live desk RTA ----------
let liveCanvas, liveG, liveMsg;
function liveCard() {
  liveCanvas = h('canvas');
  liveMsg = h('div', { class: 'muted small' }, 'Waiting for RTA data…');
  const card = h('div', { class: 'card' }, h('h3', {}, 'Desk RTA (live)'), h('div', { class: 'plot' }, liveCanvas), liveMsg);
  requestAnimationFrame(() => { liveG = fitCanvas(liveCanvas, 180); });
  return card;
}

function startLive() {
  if (!connected() || !visible) return;
  client.startRta(onFrame);
  keepAwake(true);
  cancelAnimationFrame(raf);
  let last = performance.now();
  const loop = (t) => {
    if (!visible) return;
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    drawLive(dt);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}

function onFrame(f) {
  lastFrame = f; lastFrameAt = performance.now();
  if (listening) listening.avg.add(f);
}

function drawLive(dt) {
  if (!liveG || !liveCanvas?.isConnected) return;
  const c = liveG.ctx, W = liveG.w, H = liveG.h;
  c.fillStyle = '#07090b'; c.fillRect(0, 0, W, H);
  const stale = performance.now() - lastFrameAt > 1500;
  if (liveMsg) liveMsg.textContent = stale
    ? 'No RTA data from the desk. Check the RTA source above. (If this never works: /meters/15 not answering. VERIFY ON THE DESK.)'
    : `Live · ${prefs?.pos === 'post' ? 'post-EQ' : 'pre-EQ'} · peak hold 1.5 s`;
  if (!lastFrame) return;
  let top = -128;
  for (let i = 0; i < 100; i++) top = Math.max(top, hold[i]);
  top = Math.min(0, Math.ceil((top + 4) / 10) * 10);
  const bot = top - 70;
  const y = (db) => H - 14 - Math.max(0, Math.min(1, (db - bot) / (top - bot))) * (H - 18);
  const bw = W / 100;
  c.fillStyle = stale ? '#555' : '#ffb020';
  for (let i = 0; i < 100; i++) {
    const v = lastFrame[i];
    if (v >= hold[i]) { hold[i] = v; holdAge[i] = 0; } else if ((holdAge[i] += dt) > 1.5) hold[i] = Math.max(v, hold[i] - 15 * dt);
    const yy = y(v);
    c.fillRect(i * bw + 0.5, yy, Math.max(1, bw - 1), H - 14 - yy);
  }
  c.fillStyle = '#e8eaed';
  for (let i = 0; i < 100; i++) c.fillRect(i * bw + 0.5, y(hold[i]) - 1, Math.max(1, bw - 1), 2);
  c.fillStyle = '#9aa3ad'; c.font = '10px system-ui'; c.textAlign = 'center'; c.textBaseline = 'bottom';
  for (const [i, l] of [[17, '63'], [37, '250'], [57, '1k'], [77, '4k'], [90, '10k']]) c.fillText(l, (i + 0.5) * bw, H);
  c.textAlign = 'left'; c.textBaseline = 'top'; c.fillText(`${top} dB`, 3, 2);
}

// ---------- Listen ----------
let listenEl = null;
function listenCard() { listenEl = buildListenCard(); return listenEl; }
function updateListen() { if (listenEl?.isConnected) { const n = buildListenCard(); listenEl.replaceWith(n); listenEl = n; } }
function buildListenCard() {
  const d = state.settings.deskSecs || 25;
  if (listening) {
    const left = Math.max(0, Math.ceil((listening.until - Date.now()) / 1000));
    const r = listening.avg.result();
    return h('div', { class: 'card' },
      h('h3', {}, 'Listening…'),
      h('div', { class: 'big', style: { fontSize: '2.4rem', fontWeight: 800, textAlign: 'center' } }, `${left}s`),
      h('div', { class: 'muted', style: { textAlign: 'center' } }, `Voice heard: ${r ? r.activeSeconds.toFixed(0) : 0}s of ${listening.total}s`),
      h('button', { class: 'btn block', style: { marginTop: '8px' }, onclick: cancelListen }, 'Cancel'));
  }
  const ok = prefs?.source === rtaSourceForChannel(S().ch);
  return h('div', { class: 'card' },
    h('h3', {}, 'Listen'),
    h('p', { class: 'muted small' }, 'Tap Start, then have them sing or speak normally, at their usual distance from the mic.'),
    h('div', { class: 'seg' }, ...[20, 25, 30].map((s) => h('button', { class: d === s ? 'on' : '', onclick: () => { state.settings.deskSecs = s; save(); render(); } }, `${s} s`))),
    h('button', { class: 'btn primary block', style: { marginTop: '8px', minHeight: '60px', fontSize: '1.15rem' }, disabled: !ok, onclick: startListen }, ok ? 'Start listening' : 'Point the desk RTA at this channel first'));
}

function startListen() {
  const secs = state.settings.deskSecs || 25;
  listening = { avg: new ListenAverager(), until: Date.now() + secs * 1000, total: secs };
  result = null;
  client.startRta(onFrame);
  listening.timer = setInterval(() => {
    if (Date.now() >= listening.until) finishListen();
    else updateListen();
  }, 500);
  render();
}
function cancelListen() { if (listening) { clearInterval(listening.timer); listening = null; render(); } }

async function finishListen() {
  clearInterval(listening.timer);
  const avgResult = listening.avg.result();
  listening = null;
  if (!avgResult || avgResult.activeSeconds < 8) {
    render();
    alert(`Only ${avgResult ? avgResult.activeSeconds.toFixed(0) : 0} seconds of voice were heard. Try again with them singing or speaking for longer.` +
      (avgResult ? '' : ' (No RTA data arrived: VERIFY ON THE DESK that /meters/15 answers.)'));
    return;
  }
  let current = null;
  try { current = await client.readChannelEq(S().ch); } catch { /* shown as unknown */ }
  prefs = await client.readRtaPrefs();
  runAnalysis(avgResult, current);
  render();
}

function runAnalysis(avgResult, current) {
  const ch = S().ch, type = chType(ch);
  const r = suggest(avgResult.avg, { type, pos: prefs?.pos ?? null, current });
  result = { r, current, ch, type, avgResult, at: Date.now() };
}

// ---------- Results ----------
let resCanvas;
function resultCard() {
  if (!result) return null;
  const { r, current, ch, avgResult } = result;
  resCanvas = h('canvas');
  requestAnimationFrame(() => drawResult());
  const cur = (i) => {
    if (!current) return 'unknown';
    const b = current.bands[i];
    return current.eqOn ? eq.describeBand({ ...b, f: eq.snapFreq(b.f), g: eq.snapGain(b.g), q: eq.snapQ(b.q) }) : 'EQ off';
  };
  const rows = [
    h('tr', {}, h('td', {}, 'Low cut'), h('td', {},
      h('div', { class: 'num', style: { fontWeight: 700 } }, `On · ${eq.fmtFreq(r.eq.hpf.f)}`),
      h('div', { class: 'why' }, r.reasons.hpf),
      h('div', { class: 'muted small' }, `Now: ${current ? (current.hpf.on ? `${eq.fmtFreq(eq.snapHpf(current.hpf.f))}, ${current.hpf.slope} dB/oct` : 'off') : 'unknown'}`))),
    ...r.eq.bands.map((b, i) => h('tr', {}, h('td', {}, String(i + 1)), h('td', {},
      h('div', { class: `num ${b.g < 0 ? 'cut' : b.g > 0 ? 'boost' : ''}`, style: { fontWeight: 700 } }, b.g ? eq.describeBand(b) : `${b.type} ${eq.fmtFreq(b.f)}  0.0 dB`),
      h('div', { class: 'why' }, r.reasons.bands[i]),
      h('div', { class: 'muted small' }, `Now: ${cur(i)}`)))),
  ];
  return h('div', { class: 'card' },
    h('h3', {}, `Suggestion for ${chLabel(ch)}`),
    h('div', { class: 'muted small' }, `${r.typeName} · ${avgResult.activeSeconds.toFixed(0)} s of voice · ${r.compensated ? 'current EQ taken out' : 'raw mic sound'}`),
    h('div', { class: 'alert', style: { animation: 'none', borderColor: 'var(--accent)', background: '#241a05' } },
      h('b', {}, 'Starting point, not a verdict. '),
      'This reflects the mic, how close they were and how they sang in these few seconds. Set it, then judge by ear. Nothing has been sent to the desk.'),
    avgResult.clipped ? h('p', { class: 'small', style: { color: 'var(--danger)' } }, '⚠ The desk RTA showed clipping during the listen. Results may be off.') : null,
    h('div', { class: 'plot' }, resCanvas),
    h('div', { class: 'row small', style: { gap: '14px', margin: '6px 2px' } },
      h('span', { style: { color: '#ffb020' } }, '■ Heard'), h('span', { style: { color: '#e8eaed' } }, '┅ Target'), h('span', { style: { color: '#5ad17a' } }, '■ With suggestion')),
    h('table', { class: 'eq' }, h('tbody', {}, rows)),
    ...r.notes.map((n) => h('p', { class: 'muted small' }, n)),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn grow', onclick: () => { loadIntoCurve('channel', r.eq, `Desk Listen: ${chLabel(ch)}`); window.dispatchEvent(new CustomEvent('go', { detail: 'curve' })); } }, 'Show on curve'),
      h('button', { class: 'btn primary grow', onclick: saveResult }, 'Save for singer…')));
}

function drawResult() {
  if (!resCanvas?.isConnected || !result) return;
  const g = fitCanvas(resCanvas, 200), c = g.ctx, { curves } = result.r;
  c.fillStyle = '#07090b'; c.fillRect(0, 0, g.w, g.h);
  const x = (i) => (i + 0.5) * g.w / 100;
  const top = 10, bot = -35;
  const y = (v) => (top - Math.max(bot, Math.min(top, v))) / (top - bot) * (g.h - 14);
  c.strokeStyle = '#1a1f25'; c.lineWidth = 1;
  for (let v = 0; v >= bot; v -= 10) { c.beginPath(); c.moveTo(0, y(v)); c.lineTo(g.w, y(v)); c.stroke(); }
  const line = (arr, color, width, dash) => {
    c.strokeStyle = color; c.lineWidth = width; c.setLineDash(dash || []);
    c.beginPath();
    let started = false;
    for (let i = 0; i < 100; i++) {
      if (RTA_FREQS[i] < 50) continue;
      started ? c.lineTo(x(i), y(arr[i])) : (c.moveTo(x(i), y(arr[i])), started = true);
    }
    c.stroke(); c.setLineDash([]);
  };
  line(curves.target, '#e8eaed', 1.5, [5, 4]);
  line(curves.measured, '#ffb020', 2);
  line(curves.predicted, '#5ad17a', 2);
  c.fillStyle = '#9aa3ad'; c.font = '10px system-ui'; c.textAlign = 'center';
  for (const [i, l] of [[17, '63'], [37, '250'], [57, '1k'], [77, '4k'], [90, '10k']]) c.fillText(l, x(i), g.h - 2);
}

async function saveResult() {
  const { r, ch, type } = result;
  const name = await askText('Save for a singer', 'Singer / speaker name', names[ch - 1]?.name || '');
  if (!name) return;
  saveProfile({ name, kind: 'person', mode: 'channel', eq: r.eq, notes: `Desk Listen, Ch ${pad2(ch)}, ${VOICE_TYPES.find((t) => t[0] === type)[1]}, ${new Date().toLocaleDateString()}` });
  toast(`Saved “${name}”`);
}
